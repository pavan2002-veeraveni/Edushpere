import { AttemptStatus, GradeSourceType, GradeStatus, Prisma } from "@prisma/client";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError
} from "../../common/errors.js";
import { prisma } from "../../database/prisma.js";
import { AuthenticatedUser } from "../../middleware/auth.js";
import { analyticsClient } from "../../utils/analyticsClient.js";
import { recordAuditLog, recordOutboxEvent } from "../audit/audit.service.js";
import { assertCanManageCourse, isCourseStaff } from "../courses/courses.service.js";
import { recomputeCourseProgress } from "../progress/progress.service.js";

function stripAnswerKeysFromVersion(version: {
  id: string;
  versionNumber: number;
  title: string;
  instructions: string | null;
  questions: Array<{
    sortOrder: number;
    pointsOverride: number | null;
    question: {
      id: string;
      prompt: string;
      questionType: string;
      points: number;
      options: Array<{ id: string; label: string; optionText: string; sortOrder: number }>;
    };
  }>;
}) {
  return version.questions.map((aq) => ({
    sortOrder: aq.sortOrder,
    questionId: aq.question.id,
    prompt: aq.question.prompt,
    questionType: aq.question.questionType,
    points: aq.pointsOverride ?? aq.question.points,
    options: aq.question.options.map((opt) => ({
      id: opt.id,
      label: opt.label,
      optionText: opt.optionText,
      sortOrder: opt.sortOrder
    }))
  }));
}

export async function startAssessmentAttempt(
  assessmentId: string,
  user: AuthenticatedUser,
  requestId?: string
) {
  const assessment = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    include: { policy: true }
  });
  if (!assessment || !assessment.activeVersionId) {
    throw new NotFoundError("ASSESSMENT_NOT_FOUND", "Assessment or active version not found.");
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_courseId: { userId: user.id, courseId: assessment.courseId } }
  });
  if (!enrollment || !["ACTIVE", "COMPLETED"].includes(enrollment.status)) {
    throw new ForbiddenError("ENROLLMENT_REQUIRED", "Must be enrolled in the course to attempt this assessment.");
  }

  const policy = assessment.policy;
  if (policy?.requireSequentialLessons) {
    const requiredLessons = await prisma.lesson.findMany({
      where: {
        isRequired: true,
        isPublished: true,
        topic: {
          courseId: assessment.courseId,
          ...(assessment.topicId ? { id: assessment.topicId } : {})
        }
      },
      select: { id: true }
    });
    if (requiredLessons.length > 0) {
      const completed = await prisma.lessonProgress.count({
        where: {
          enrollmentId: enrollment.id,
          lessonId: { in: requiredLessons.map((l) => l.id) },
          status: "COMPLETED"
        }
      });
      if (completed < requiredLessons.length) {
        throw new ForbiddenError(
          "ASSESSMENT_LOCKED",
          "Complete all required lessons before starting this assessment."
        );
      }
    }
  }

  if (policy?.dueAt && new Date() > policy.dueAt && !policy.allowLateSubmission) {
    throw new ForbiddenError("ASSESSMENT_DEADLINE_PASSED", "The deadline for this assessment has passed.");
  }

  const versionId = assessment.activeVersionId;

  const attempt = await prisma.$transaction(
    async (tx) => {
      // Lock enrollment row to serialize concurrent start attempts per learner
      await tx.$queryRaw`SELECT id FROM enrollments WHERE id = ${enrollment.id}::uuid FOR UPDATE`;

      const existingAttempts = await tx.assessmentAttempt.findMany({
        where: {
          userId: user.id,
          assessmentVersion: { assessmentId }
        },
        orderBy: { attemptNumber: "desc" }
      });

      const inProgress = existingAttempts.find((a) => a.status === AttemptStatus.IN_PROGRESS);
      if (inProgress) {
        if (inProgress.expiresAt && new Date() > inProgress.expiresAt) {
          await tx.assessmentAttempt.update({
            where: { id: inProgress.id },
            data: { status: AttemptStatus.EXPIRED }
          });
        } else {
          return inProgress;
        }
      }

      const maxAttempts = policy?.maxAttempts ?? 3;
      if (existingAttempts.length >= maxAttempts) {
        throw new ConflictError(
          "ATTEMPT_LIMIT_EXCEEDED",
          `Maximum allowed attempts (${maxAttempts}) reached for this assessment.`
        );
      }

      const expiresAt = policy?.timeLimitMinutes
        ? new Date(Date.now() + policy.timeLimitMinutes * 60 * 1000)
        : null;

      const created = await tx.assessmentAttempt.create({
        data: {
          assessmentVersionId: versionId,
          enrollmentId: enrollment.id,
          userId: user.id,
          attemptNumber: existingAttempts.length + 1,
          status: AttemptStatus.IN_PROGRESS,
          expiresAt
        }
      });

      await recordAuditLog(
        {
          actorId: user.id,
          action: "ASSESSMENT_ATTEMPT_STARTED",
          resourceType: "AssessmentAttempt",
          resourceId: created.id,
          requestId,
          afterJson: { assessmentId, attemptNumber: created.attemptNumber }
        },
        tx
      );

      return created;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
  );

  const version = await prisma.assessmentVersion.findUniqueOrThrow({
    where: { id: attempt.assessmentVersionId },
    include: {
      questions: {
        orderBy: { sortOrder: "asc" },
        include: {
          question: {
            include: { options: { orderBy: { sortOrder: "asc" } } }
          }
        }
      }
    }
  });

  return {
    attempt,
    questions: stripAnswerKeysFromVersion(version)
  };
}

export async function getAttemptDetails(attemptId: string, user: AuthenticatedUser) {
  const attempt = await prisma.assessmentAttempt.findUnique({
    where: { id: attemptId },
    include: {
      assessmentVersion: {
        include: {
          assessment: { include: { policy: true } },
          questions: {
            orderBy: { sortOrder: "asc" },
            include: {
              question: { include: { options: { orderBy: { sortOrder: "asc" } } } }
            }
          }
        }
      },
      answers: true,
      result: true
    }
  });

  if (!attempt) throw new NotFoundError("ATTEMPT_NOT_FOUND", "Assessment attempt not found.");

  const { isStaff } = await isCourseStaff(attempt.assessmentVersion.assessment.courseId, user);
  if (!isStaff && attempt.userId !== user.id) {
    throw new ForbiddenError("FORBIDDEN", "You can only access your own assessment attempts.");
  }

  const policy = attempt.assessmentVersion.assessment.policy;
  const revealAnswers =
    isStaff ||
    (attempt.status === AttemptStatus.GRADED && (policy?.showCorrectAfterSubmit ?? true));

  const questions = attempt.assessmentVersion.questions.map((aq) => ({
    sortOrder: aq.sortOrder,
    questionId: aq.question.id,
    prompt: aq.question.prompt,
    questionType: aq.question.questionType,
    points: aq.pointsOverride ?? aq.question.points,
    ...(revealAnswers ? { explanation: aq.question.explanation } : {}),
    options: aq.question.options.map((opt) => ({
      id: opt.id,
      label: opt.label,
      optionText: opt.optionText,
      sortOrder: opt.sortOrder,
      ...(revealAnswers ? { isCorrect: opt.isCorrect } : {})
    }))
  }));

  return {
    id: attempt.id,
    attemptNumber: attempt.attemptNumber,
    status: attempt.status,
    startedAt: attempt.startedAt,
    submittedAt: attempt.submittedAt,
    expiresAt: attempt.expiresAt,
    assessmentId: attempt.assessmentVersion.assessmentId,
    assessmentTitle: attempt.assessmentVersion.title,
    questions,
    answers: attempt.answers,
    result: attempt.result
  };
}

export async function submitAssessmentAttempt(
  attemptId: string,
  input: {
    answers: Array<{ questionId: string; selectedOptionIds: string[] }>;
    clientSubmissionId?: string;
  },
  user: AuthenticatedUser,
  correlationId?: string
) {
  if (input.clientSubmissionId) {
    const existingByClientId = await prisma.assessmentAttempt.findUnique({
      where: { clientSubmissionId: input.clientSubmissionId },
      include: { result: true }
    });
    if (existingByClientId && existingByClientId.userId === user.id && existingByClientId.result) {
      return { attempt: existingByClientId, result: existingByClientId.result, idempotentReplay: true };
    }
  }

  const attempt = await prisma.assessmentAttempt.findUnique({
    where: { id: attemptId },
    include: {
      assessmentVersion: {
        include: {
          assessment: { include: { policy: true } },
          questions: {
            orderBy: { sortOrder: "asc" },
            include: {
              question: { include: { options: true } }
            }
          }
        }
      }
    }
  });

  if (!attempt) throw new NotFoundError("ATTEMPT_NOT_FOUND", "Assessment attempt not found.");
  if (attempt.userId !== user.id) {
    throw new ForbiddenError("FORBIDDEN", "Cannot submit another learner's attempt.");
  }

  if (attempt.expiresAt && new Date() > attempt.expiresAt && !attempt.assessmentVersion.assessment.policy?.allowLateSubmission) {
    await prisma.assessmentAttempt.updateMany({
      where: { id: attemptId, status: AttemptStatus.IN_PROGRESS },
      data: { status: AttemptStatus.EXPIRED }
    });
    throw new ForbiddenError("ATTEMPT_EXPIRED", "Assessment time limit expired.");
  }

  // Validate all submitted question IDs belong to this AssessmentVersion
  const allowedQuestionIds = new Set(attempt.assessmentVersion.questions.map((q) => q.questionId));
  for (const ans of input.answers) {
    if (!allowedQuestionIds.has(ans.questionId)) {
      throw new BadRequestError("INVALID_QUESTION_ID", `Question ${ans.questionId} does not belong to this attempt.`);
    }
  }

  // Atomic conditional claim prevents concurrent duplicate submission race condition
  const claim = await prisma.assessmentAttempt.updateMany({
    where: { id: attemptId, status: AttemptStatus.IN_PROGRESS },
    data: {
      status: AttemptStatus.SUBMITTED,
      submittedAt: new Date(),
      ...(input.clientSubmissionId ? { clientSubmissionId: input.clientSubmissionId } : {})
    }
  });

  if (claim.count === 0) {
    throw new ConflictError("DUPLICATE_SUBMISSION", "This assessment attempt has already been submitted.");
  }

  const passingScorePct = attempt.assessmentVersion.assessment.policy?.passingScorePct ?? 70;
  let graded;
  try {
    graded = await analyticsClient.gradeMcq(
      {
        attempt_id: attempt.id,
        passing_score_pct: passingScorePct,
        questions: attempt.assessmentVersion.questions.map((aq) => ({
          question_id: aq.question.id,
          question_type: aq.question.questionType,
          points: aq.pointsOverride ?? aq.question.points,
          correct_option_ids: aq.question.options.filter((o) => o.isCorrect).map((o) => o.id),
          partial_credit: aq.question.questionType === "MULTIPLE_CHOICE"
        })),
        answers: input.answers.map((a) => ({
          question_id: a.questionId,
          selected_option_ids: a.selectedOptionIds
        }))
      },
      correlationId
    );
  } catch (err) {
    // Compensate on transient FastAPI failure/timeout so attempt remains safely retryable
    await prisma.assessmentAttempt.update({
      where: { id: attemptId },
      data: { status: AttemptStatus.IN_PROGRESS, submittedAt: null }
    });
    throw err;
  }

  return prisma.$transaction(async (tx) => {
    for (const item of graded.item_results) {
      await tx.attemptAnswer.upsert({
        where: { attemptId_questionId: { attemptId: attempt.id, questionId: item.question_id } },
        create: {
          attemptId: attempt.id,
          questionId: item.question_id,
          selectedOptionIds: item.selected_option_ids,
          isCorrect: item.is_correct,
          pointsEarned: item.points_earned
        },
        update: {
          selectedOptionIds: item.selected_option_ids,
          isCorrect: item.is_correct,
          pointsEarned: item.points_earned
        }
      });
    }

    const result = await tx.assessmentResult.create({
      data: {
        attemptId: attempt.id,
        rawScore: graded.raw_score,
        maxScore: graded.max_score,
        percentage: graded.percentage,
        passed: graded.passed,
        gradedByService: "edusphere-analytics",
        gradingMetaJson: graded as unknown as Prisma.InputJsonValue
      }
    });

    const updatedAttempt = await tx.assessmentAttempt.update({
      where: { id: attempt.id },
      data: { status: AttemptStatus.GRADED }
    });

    await tx.grade.create({
      data: {
        enrollmentId: attempt.enrollmentId,
        userId: attempt.userId,
        courseId: attempt.assessmentVersion.assessment.courseId,
        sourceType: GradeSourceType.ASSESSMENT,
        assessmentResultId: result.id,
        score: graded.raw_score,
        maxScore: graded.max_score,
        percentage: graded.percentage,
        passed: graded.passed,
        status: GradeStatus.FINAL
      }
    });

    const courseProgress = await recomputeCourseProgress(attempt.enrollmentId, tx);

    await recordAuditLog(
      {
        actorId: user.id,
        action: "ASSESSMENT_ATTEMPT_GRADED",
        resourceType: "AssessmentAttempt",
        resourceId: attempt.id,
        requestId: correlationId,
        afterJson: {
          rawScore: graded.raw_score,
          maxScore: graded.max_score,
          percentage: graded.percentage,
          passed: graded.passed
        }
      },
      tx
    );

    await recordOutboxEvent(
      {
        aggregateType: "AssessmentAttempt",
        aggregateId: attempt.id,
        eventType: "EMAIL_ASSESSMENT_GRADED",
        idempotencyKey: `assess-graded:${attempt.id}`,
        payload: {
          userId: attempt.userId,
          courseId: attempt.assessmentVersion.assessment.courseId,
          assessmentTitle: attempt.assessmentVersion.title,
          percentage: graded.percentage,
          passed: graded.passed
        }
      },
      tx
    );

    return { attempt: updatedAttempt, result, courseProgress };
  });
}

export async function reEvaluateAttempt(
  attemptId: string,
  user: AuthenticatedUser,
  correlationId?: string
) {
  const attempt = await prisma.assessmentAttempt.findUnique({
    where: { id: attemptId },
    include: {
      answers: true,
      result: true,
      assessmentVersion: {
        include: {
          assessment: { include: { policy: true } },
          questions: {
            include: { question: { include: { options: true } } }
          }
        }
      }
    }
  });

  if (!attempt) throw new NotFoundError("ATTEMPT_NOT_FOUND", "Attempt not found.");
  await assertCanManageCourse(attempt.assessmentVersion.assessment.courseId, user);
  if (attempt.status !== AttemptStatus.GRADED && attempt.status !== AttemptStatus.SUBMITTED) {
    throw new BadRequestError("NOT_SUBMITTED", "Only submitted or graded attempts can be re-evaluated.");
  }

  const passingScorePct = attempt.assessmentVersion.assessment.policy?.passingScorePct ?? 70;
  const graded = await analyticsClient.gradeMcq(
    {
      attempt_id: attempt.id,
      passing_score_pct: passingScorePct,
      questions: attempt.assessmentVersion.questions.map((aq) => ({
        question_id: aq.question.id,
        question_type: aq.question.questionType,
        points: aq.pointsOverride ?? aq.question.points,
        correct_option_ids: aq.question.options.filter((o) => o.isCorrect).map((o) => o.id),
        partial_credit: aq.question.questionType === "MULTIPLE_CHOICE"
      })),
      answers: attempt.answers.map((a) => ({
        question_id: a.questionId,
        selected_option_ids: a.selectedOptionIds
      }))
    },
    correlationId
  );

  return prisma.$transaction(async (tx) => {
    for (const item of graded.item_results) {
      await tx.attemptAnswer.updateMany({
        where: { attemptId: attempt.id, questionId: item.question_id },
        data: { isCorrect: item.is_correct, pointsEarned: item.points_earned }
      });
    }

    const updatedResult = await tx.assessmentResult.upsert({
      where: { attemptId: attempt.id },
      create: {
        attemptId: attempt.id,
        rawScore: graded.raw_score,
        maxScore: graded.max_score,
        percentage: graded.percentage,
        passed: graded.passed,
        gradedByService: "edusphere-analytics-reeval"
      },
      update: {
        rawScore: graded.raw_score,
        maxScore: graded.max_score,
        percentage: graded.percentage,
        passed: graded.passed,
        gradedByService: "edusphere-analytics-reeval",
        gradedAt: new Date()
      }
    });

    await tx.grade.updateMany({
      where: { assessmentResultId: updatedResult.id },
      data: {
        score: graded.raw_score,
        maxScore: graded.max_score,
        percentage: graded.percentage,
        passed: graded.passed,
        gradedById: user.id,
        status: GradeStatus.RE_EVALUATED,
        gradedAt: new Date()
      }
    });

    await recomputeCourseProgress(attempt.enrollmentId, tx);

    await recordAuditLog(
      {
        actorId: user.id,
        action: "ASSESSMENT_RE_EVALUATED",
        resourceType: "AssessmentAttempt",
        resourceId: attempt.id,
        requestId: correlationId,
        beforeJson: attempt.result
          ? { percentage: attempt.result.percentage, passed: attempt.result.passed }
          : null,
        afterJson: { percentage: graded.percentage, passed: graded.passed }
      },
      tx
    );

    return updatedResult;
  });
}
