import { Prisma, ProgressStatus } from "@prisma/client";
import { NotFoundError } from "../../common/errors.js";
import { prisma } from "../../database/prisma.js";
import { assertLessonAccessible } from "../lessons/lessons.routes.js";

export async function recomputeCourseProgress(
  enrollmentId: string,
  tx?: Prisma.TransactionClient
) {
  const db = tx ?? prisma;
  const enrollment = await db.enrollment.findUniqueOrThrow({
    where: { id: enrollmentId },
    include: {
      course: {
        include: {
          topics: {
            include: {
              lessons: { where: { isRequired: true, isPublished: true }, select: { id: true } }
            }
          },
          assessments: { where: { isRequired: true }, include: { policy: true } },
          assignments: { where: { isRequired: true } }
        }
      }
    }
  });

  const requiredLessonIds = enrollment.course.topics.flatMap((t) => t.lessons.map((l) => l.id));
  const totalRequiredLessons = requiredLessonIds.length;
  const completedLessons =
    totalRequiredLessons > 0
      ? await db.lessonProgress.count({
          where: {
            enrollmentId,
            lessonId: { in: requiredLessonIds },
            status: ProgressStatus.COMPLETED
          }
        })
      : 0;

  const progressPct =
    totalRequiredLessons > 0
      ? Math.round((completedLessons / totalRequiredLessons) * 10000) / 100
      : 100;

  const assessmentGrades = await db.grade.findMany({
    where: { enrollmentId, sourceType: "ASSESSMENT" }
  });
  const assignmentGrades = await db.grade.findMany({
    where: { enrollmentId, sourceType: "ASSIGNMENT" }
  });

  const assessmentScoreAvg =
    assessmentGrades.length > 0
      ? Math.round(
          (assessmentGrades.reduce((a, g) => a + g.percentage, 0) / assessmentGrades.length) * 100
        ) / 100
      : null;

  const assignmentScoreAvg =
    assignmentGrades.length > 0
      ? Math.round(
          (assignmentGrades.reduce((a, g) => a + g.percentage, 0) / assignmentGrades.length) * 100
        ) / 100
      : null;

  // Check assessment & assignment completion for eligibility
  let allAssessmentsPassed = true;
  for (const assess of enrollment.course.assessments) {
    const passedAttempt = await db.assessmentAttempt.findFirst({
      where: {
        enrollmentId,
        assessmentVersion: { assessmentId: assess.id },
        result: { passed: true }
      }
    });
    if (!passedAttempt) {
      allAssessmentsPassed = false;
      break;
    }
  }

  let allAssignmentsPassed = true;
  for (const assign of enrollment.course.assignments) {
    const passedSub = await db.grade.findFirst({
      where: {
        enrollmentId,
        sourceType: "ASSIGNMENT",
        passed: true,
        submission: { assignmentId: assign.id }
      }
    });
    if (!passedSub) {
      allAssignmentsPassed = false;
      break;
    }
  }

  const isEligibleForCertificate =
    completedLessons >= totalRequiredLessons && allAssessmentsPassed && allAssignmentsPassed;

  return db.courseProgress.upsert({
    where: { enrollmentId },
    create: {
      enrollmentId,
      completedLessons,
      totalRequiredLessons,
      progressPct,
      assessmentScoreAvg,
      assignmentScoreAvg,
      isEligibleForCertificate,
      lastActivityAt: new Date()
    },
    update: {
      completedLessons,
      totalRequiredLessons,
      progressPct,
      assessmentScoreAvg,
      assignmentScoreAvg,
      isEligibleForCertificate,
      lastActivityAt: new Date()
    }
  });
}

export async function recordLessonProgress(params: {
  lessonId: string;
  userId: string;
  watchSeconds?: number;
  lastPositionSeconds?: number;
  completed?: boolean;
}) {
  // Server-side enrollment + sequential lesson lock verification
  const { lesson, enrollment } = await assertLessonAccessible(params.lessonId, params.userId, false);
  if (!enrollment) {
    throw new NotFoundError("ENROLLMENT_NOT_FOUND", "Active enrollment required to track progress.");
  }

  const nextStatus = params.completed ? ProgressStatus.COMPLETED : ProgressStatus.IN_PROGRESS;
  const pct = params.completed
    ? 100
    : Math.min(
        99,
        Math.round(
          ((params.watchSeconds ?? 0) / Math.max(1, lesson.durationSeconds)) * 100
        )
      );

  return prisma.$transaction(async (tx) => {
    const existing = await tx.lessonProgress.findUnique({
      where: { enrollmentId_lessonId: { enrollmentId: enrollment.id, lessonId: lesson.id } }
    });

    const finalStatus =
      existing?.status === ProgressStatus.COMPLETED ? ProgressStatus.COMPLETED : nextStatus;

    const lessonProgress = await tx.lessonProgress.upsert({
      where: { enrollmentId_lessonId: { enrollmentId: enrollment.id, lessonId: lesson.id } },
      create: {
        enrollmentId: enrollment.id,
        lessonId: lesson.id,
        status: finalStatus,
        watchSeconds: params.watchSeconds ?? 0,
        lastPositionSeconds: params.lastPositionSeconds ?? 0,
        completionPct: finalStatus === ProgressStatus.COMPLETED ? 100 : pct,
        completedAt: finalStatus === ProgressStatus.COMPLETED ? new Date() : null
      },
      update: {
        status: finalStatus,
        watchSeconds: Math.max(existing?.watchSeconds ?? 0, params.watchSeconds ?? 0),
        lastPositionSeconds: params.lastPositionSeconds ?? existing?.lastPositionSeconds ?? 0,
        completionPct:
          finalStatus === ProgressStatus.COMPLETED
            ? 100
            : Math.max(existing?.completionPct ?? 0, pct),
        completedAt:
          finalStatus === ProgressStatus.COMPLETED ? (existing?.completedAt ?? new Date()) : null
      }
    });

    await tx.learningActivityLog.create({
      data: {
        userId: params.userId,
        courseId: lesson.topic.courseId,
        lessonId: lesson.id,
        eventType: finalStatus === ProgressStatus.COMPLETED ? "LESSON_COMPLETED" : "LESSON_PROGRESS",
        durationSeconds: params.watchSeconds ?? 0
      }
    });

    const courseProgress = await recomputeCourseProgress(enrollment.id, tx);

    return { lessonProgress, courseProgress };
  });
}
