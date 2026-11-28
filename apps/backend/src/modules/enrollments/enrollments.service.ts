import { CourseStatus, EnrollmentStatus, Prisma } from "@prisma/client";
import { ConflictError, ForbiddenError, NotFoundError } from "../../common/errors.js";
import { prisma } from "../../database/prisma.js";
import { recordAuditLog, recordOutboxEvent } from "../audit/audit.service.js";

export async function enrollLearnerInCourse(
  params: {
    userId: string;
    courseId: string;
    cohortCode?: string;
    paymentRef?: string;
  },
  requestId?: string
) {
  const course = await prisma.course.findFirst({
    where: { id: params.courseId, deletedAt: null },
    include: {
      prerequisites: {
        include: { prerequisiteCourse: { select: { id: true, title: true } } }
      },
      topics: {
        include: {
          lessons: { where: { isRequired: true, isPublished: true }, select: { id: true } }
        }
      }
    }
  });

  if (!course) {
    throw new NotFoundError("COURSE_NOT_FOUND", "Course not found.");
  }
  if (course.status !== CourseStatus.PUBLISHED) {
    throw new ForbiddenError("COURSE_NOT_PUBLISHED", "Cannot enroll in an unpublished course.");
  }

  // Evaluate course prerequisites server-side
  for (const prereq of course.prerequisites) {
    const prereqEnrollment = await prisma.enrollment.findUnique({
      where: {
        userId_courseId: {
          userId: params.userId,
          courseId: prereq.prerequisiteCourseId
        }
      },
      include: { courseProgress: true }
    });

    if (
      !prereqEnrollment ||
      (prereqEnrollment.status !== EnrollmentStatus.COMPLETED &&
        (prereqEnrollment.courseProgress?.progressPct ?? 0) < 100)
    ) {
      throw new ForbiddenError(
        "PREREQUISITE_NOT_MET",
        `Complete prerequisite course '${prereq.prerequisiteCourse.title}' before enrolling.`
      );
    }

    if (prereq.minScorePct !== null) {
      const scores = [
        prereqEnrollment.courseProgress?.assessmentScoreAvg,
        prereqEnrollment.courseProgress?.assignmentScoreAvg
      ].filter((v): v is number => v !== null && v !== undefined);
      const avg = scores.length > 0 ? scores.reduce((a, b) => a + b, 0) / scores.length : 100;
      if (avg < prereq.minScorePct) {
        throw new ForbiddenError(
          "PREREQUISITE_SCORE_NOT_MET",
          `Minimum score of ${prereq.minScorePct}% in '${prereq.prerequisiteCourse.title}' is required.`
        );
      }
    }
  }

  // Paid course check
  if (course.priceCents > 0) {
    if (!params.paymentRef) {
      throw new ForbiddenError(
        "PAYMENT_REQUIRED",
        "This course requires verified sandbox payment confirmation before enrollment."
      );
    }
    const paymentEvent = await prisma.webhookEvent.findFirst({
      where: {
        provider: "PAYMENT_SANDBOX",
        externalEventId: params.paymentRef,
        status: "PROCESSED",
        signatureValid: true
      }
    });
    if (!paymentEvent) {
      throw new ForbiddenError(
        "INVALID_PAYMENT_REF",
        "Payment reference is not verified or has not succeeded."
      );
    }
  }

  const totalRequiredLessons = course.topics.reduce((acc, t) => acc + t.lessons.length, 0);

  try {
    return await prisma.$transaction(
      async (tx) => {
        const existing = await tx.enrollment.findUnique({
          where: { userId_courseId: { userId: params.userId, courseId: params.courseId } }
        });
        if (existing) {
          throw new ConflictError("ALREADY_ENROLLED", "Learner is already enrolled in this course.");
        }

        const enrollment = await tx.enrollment.create({
          data: {
            userId: params.userId,
            courseId: params.courseId,
            cohortCode: params.cohortCode ?? "COHORT-2026-Q4",
            status: EnrollmentStatus.ACTIVE,
            paymentRef: params.paymentRef ?? null
          }
        });

        const progress = await tx.courseProgress.create({
          data: {
            enrollmentId: enrollment.id,
            completedLessons: 0,
            totalRequiredLessons,
            progressPct: 0,
            lastActivityAt: new Date()
          }
        });

        const user = await tx.user.findUnique({
          where: { id: params.userId },
          select: { email: true, fullName: true }
        });

        await recordAuditLog(
          {
            actorId: params.userId,
            action: "COURSE_ENROLLED",
            resourceType: "Enrollment",
            resourceId: enrollment.id,
            requestId,
            afterJson: { courseId: course.id, cohortCode: enrollment.cohortCode }
          },
          tx
        );

        await recordOutboxEvent(
          {
            aggregateType: "Enrollment",
            aggregateId: enrollment.id,
            eventType: "EMAIL_ENROLLMENT_CONFIRMED",
            idempotencyKey: `enroll:${enrollment.id}`,
            payload: {
              userId: params.userId,
              email: user?.email,
              fullName: user?.fullName,
              courseId: course.id,
              courseTitle: course.title,
              enrollmentId: enrollment.id
            }
          },
          tx
        );

        return { enrollment, courseProgress: progress };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    );
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && (err.code === "P2002" || err.code === "P2034")) {
      throw new ConflictError("ALREADY_ENROLLED", "Concurrent or duplicate enrollment rejected.");
    }
    throw err;
  }
}
