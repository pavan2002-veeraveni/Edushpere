import { RoleName } from "@prisma/client";
import { Request, Response, Router } from "express";
import { asyncHandler } from "../../common/asyncHandler.js";
import { ForbiddenError, NotFoundError } from "../../common/errors.js";
import { sendSuccess } from "../../common/response.js";
import { prisma } from "../../database/prisma.js";
import { requireAuth, requireRoles } from "../../middleware/auth.js";
import { analyticsClient } from "../../utils/analyticsClient.js";
import { assertCanManageCourse } from "../courses/courses.service.js";

const router = Router();

function daysBetween(a: Date, b: Date): number {
  return Math.max(0, Math.floor((a.getTime() - b.getTime()) / (1000 * 60 * 60 * 24)));
}

router.get(
  "/platform/summary",
  requireAuth,
  requireRoles(RoleName.ADMIN, RoleName.INSTRUCTOR),
  asyncHandler(async (_req: Request, res: Response) => {
    const [totalUsers, totalCourses, publishedCourses, totalEnrollments, completedEnrollments, totalCertificates, totalSubmissions, pendingSubmissions] =
      await Promise.all([
        prisma.user.count(),
        prisma.course.count({ where: { deletedAt: null } }),
        prisma.course.count({ where: { deletedAt: null, status: "PUBLISHED" } }),
        prisma.enrollment.count(),
        prisma.enrollment.count({ where: { status: "COMPLETED" } }),
        prisma.certificate.count({ where: { revokedAt: null } }),
        prisma.assignmentSubmission.count(),
        prisma.assignmentSubmission.count({ where: { status: { in: ["SUBMITTED", "UNDER_REVIEW"] } } })
      ]);

    sendSuccess(res, {
      totalUsers,
      totalCourses,
      publishedCourses,
      totalEnrollments,
      completedEnrollments,
      completionRatePct:
        totalEnrollments > 0 ? Math.round((completedEnrollments / totalEnrollments) * 10000) / 100 : 0,
      totalCertificates,
      totalSubmissions,
      pendingSubmissions
    });
  })
);

router.get(
  "/courses/:courseId",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const courseId = req.params.courseId!;
    await assertCanManageCourse(courseId, req.user!);

    const course = await prisma.course.findUnique({
      where: { id: courseId },
      include: {
        topics: {
          orderBy: { sortOrder: "asc" },
          include: {
            lessons: { orderBy: { sortOrder: "asc" } }
          }
        },
        enrollments: {
          include: {
            courseProgress: true,
            attempts: { include: { result: true } },
            submissions: true
          }
        }
      }
    });
    if (!course) throw new NotFoundError("COURSE_NOT_FOUND", "Course not found.");

    const now = new Date();
    const lessonProgressRows = await prisma.lessonProgress.findMany({
      where: { enrollment: { courseId } }
    });

    const enrollmentsInput = course.enrollments.map((enr) => ({
      enrollment_id: enr.id,
      user_id: enr.userId,
      cohort_code: enr.cohortCode,
      status: enr.status,
      progress_pct: enr.courseProgress?.progressPct ?? 0,
      assessment_avg: enr.courseProgress?.assessmentScoreAvg ?? null,
      assignment_avg: enr.courseProgress?.assignmentScoreAvg ?? null,
      days_since_last_activity: daysBetween(
        now,
        enr.courseProgress?.lastActivityAt ?? enr.enrolledAt
      ),
      failed_attempts: enr.attempts.filter((a) => a.result && !a.result.passed).length,
      missed_deadlines: 0
    }));

    const lessonsInput = course.topics.flatMap((topic) =>
      topic.lessons.map((lesson) => {
        const rows = lessonProgressRows.filter((lp) => lp.lessonId === lesson.id);
        const started = rows.filter((r) => r.status !== "NOT_STARTED").length;
        const completed = rows.filter((r) => r.status === "COMPLETED").length;
        const avgWatch =
          rows.length > 0 ? rows.reduce((a, r) => a + r.watchSeconds, 0) / rows.length : 0;
        return {
          lesson_id: lesson.id,
          title: lesson.title,
          topic_title: topic.title,
          sort_order: topic.sortOrder * 100 + lesson.sortOrder,
          started_count: started,
          completed_count: completed,
          avg_watch_seconds: avgWatch
        };
      })
    );

    const data = await analyticsClient.courseCompletionAnalytics(
      {
        course_id: course.id,
        course_title: course.title,
        enrollments: enrollmentsInput,
        lessons: lessonsInput
      },
      res.locals.correlationId
    );

    sendSuccess(res, data);
  })
);

router.get(
  "/learners/:learnerId",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const learnerId = req.params.learnerId!;
    const isStaffOrAdmin = req.user!.roles.some((r) => r === RoleName.ADMIN || r === RoleName.INSTRUCTOR);
    if (learnerId !== req.user!.id && !isStaffOrAdmin) {
      throw new ForbiddenError("FORBIDDEN", "Cannot inspect another learner's analytics.");
    }

    const user = await prisma.user.findUnique({
      where: { id: learnerId },
      include: {
        enrollments: {
          include: {
            course: true,
            courseProgress: true,
            lessonProgress: true
          }
        },
        attempts: {
          where: { result: { isNot: null } },
          orderBy: { submittedAt: "asc" },
          include: { result: true }
        }
      }
    });
    if (!user) throw new NotFoundError("USER_NOT_FOUND", "Learner not found.");

    const now = new Date();
    const data = await analyticsClient.learnerProgressAnalytics(
      {
        learner_id: user.id,
        learner_name: user.fullName,
        courses: user.enrollments.map((enr) => ({
          course_id: enr.courseId,
          course_title: enr.course.title,
          progress_pct: enr.courseProgress?.progressPct ?? 0,
          completed_lessons: enr.courseProgress?.completedLessons ?? 0,
          total_required_lessons: enr.courseProgress?.totalRequiredLessons ?? 0,
          assessment_avg: enr.courseProgress?.assessmentScoreAvg ?? null,
          assignment_avg: enr.courseProgress?.assignmentScoreAvg ?? null,
          total_study_seconds: enr.lessonProgress.reduce((a, lp) => a + lp.watchSeconds, 0),
          days_since_last_activity: daysBetween(
            now,
            enr.courseProgress?.lastActivityAt ?? enr.enrolledAt
          )
        })),
        recent_assessment_scores: user.attempts
          .map((a) => a.result?.percentage)
          .filter((v): v is number => v !== undefined)
      },
      res.locals.correlationId
    );

    sendSuccess(res, data);
  })
);

router.get(
  "/cohorts/:cohortId",
  requireAuth,
  requireRoles(RoleName.INSTRUCTOR, RoleName.ADMIN),
  asyncHandler(async (req: Request, res: Response) => {
    const cohortId = req.params.cohortId!;
    const enrollments = await prisma.enrollment.findMany({
      where: { cohortCode: cohortId },
      include: {
        courseProgress: true,
        attempts: { include: { result: true } }
      }
    });

    const now = new Date();
    const data = await analyticsClient.cohortPerformanceAnalytics(
      {
        cohort_id: cohortId,
        enrollments: enrollments.map((enr) => ({
          enrollment_id: enr.id,
          user_id: enr.userId,
          cohort_code: enr.cohortCode,
          status: enr.status,
          progress_pct: enr.courseProgress?.progressPct ?? 0,
          assessment_avg: enr.courseProgress?.assessmentScoreAvg ?? null,
          assignment_avg: enr.courseProgress?.assignmentScoreAvg ?? null,
          days_since_last_activity: daysBetween(
            now,
            enr.courseProgress?.lastActivityAt ?? enr.enrolledAt
          ),
          failed_attempts: enr.attempts.filter((a) => a.result && !a.result.passed).length,
          missed_deadlines: 0
        }))
      },
      res.locals.correlationId
    );

    sendSuccess(res, data);
  })
);

router.get(
  "/at-risk",
  requireAuth,
  requireRoles(RoleName.INSTRUCTOR, RoleName.ADMIN),
  asyncHandler(async (req: Request, res: Response) => {
    const courseId = typeof req.query.courseId === "string" ? req.query.courseId : undefined;
    const isAdmin = req.user!.roles.includes(RoleName.ADMIN);

    const enrollments = await prisma.enrollment.findMany({
      where: {
        ...(courseId ? { courseId } : {}),
        ...(!isAdmin ? { course: { instructors: { some: { userId: req.user!.id } } } } : {})
      },
      include: {
        user: { select: { id: true, fullName: true, email: true } },
        course: { select: { id: true, title: true } },
        courseProgress: true,
        attempts: { include: { result: true } }
      }
    });

    const now = new Date();
    const analytics = await analyticsClient.atRiskAnalytics(
      {
        course_id: courseId ?? null,
        enrollments: enrollments.map((enr) => ({
          enrollment_id: enr.id,
          user_id: enr.userId,
          cohort_code: enr.cohortCode,
          status: enr.status,
          progress_pct: enr.courseProgress?.progressPct ?? 0,
          assessment_avg: enr.courseProgress?.assessmentScoreAvg ?? null,
          assignment_avg: enr.courseProgress?.assignmentScoreAvg ?? null,
          days_since_last_activity: daysBetween(
            now,
            enr.courseProgress?.lastActivityAt ?? enr.enrolledAt
          ),
          failed_attempts: enr.attempts.filter((a) => a.result && !a.result.passed).length,
          missed_deadlines: 0
        }))
      },
      res.locals.correlationId
    );

    const enrollmentLookup = new Map(
      enrollments.map((e) => [
        e.id,
        { learnerName: e.user.fullName, learnerEmail: e.user.email, courseTitle: e.course.title }
      ])
    );

    const enrichedLearners = Array.isArray(analytics.learners)
      ? analytics.learners.map((item: Record<string, unknown>) => ({
          ...item,
          ...(enrollmentLookup.get(String(item.enrollment_id)) ?? {})
        }))
      : [];

    sendSuccess(res, { ...analytics, learners: enrichedLearners });
  })
);

export const analyticsRouter = router;
