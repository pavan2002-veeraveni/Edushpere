import { GradeSourceType, GradeStatus, RoleName, SubmissionStatus } from "@prisma/client";
import { Request, Response, Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../common/asyncHandler.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../common/errors.js";
import { sendSuccess } from "../../common/response.js";
import { prisma } from "../../database/prisma.js";
import { requireAuth, requireRoles } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { analyticsClient } from "../../utils/analyticsClient.js";
import { recordAuditLog, recordOutboxEvent } from "../audit/audit.service.js";
import { isCourseStaff } from "../courses/courses.service.js";
import { recomputeCourseProgress } from "../progress/progress.service.js";

const router = Router();

const gradeSubmissionSchema = z.object({
  criteriaScores: z
    .array(
      z.object({
        criterionId: z.string().uuid(),
        pointsAwarded: z.number().min(0),
        comment: z.string().max(1000).optional()
      })
    )
    .optional(),
  directScore: z.number().min(0).optional(),
  feedbackSummary: z.string().min(3).max(4000),
  strengths: z.string().max(2000).optional(),
  improvements: z.string().max(2000).optional()
});

router.post(
  "/submissions/:id/grade",
  requireAuth,
  requireRoles(RoleName.ASSESSOR, RoleName.INSTRUCTOR, RoleName.ADMIN),
  validateBody(gradeSubmissionSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const submissionId = req.params.id!;
    const submission = await prisma.assignmentSubmission.findUnique({
      where: { id: submissionId },
      include: {
        learner: { select: { id: true, email: true, fullName: true } },
        assignment: {
          include: {
            rubric: { include: { criteria: { orderBy: { sortOrder: "asc" } } } }
          }
        },
        grades: true
      }
    });

    if (!submission) throw new NotFoundError("SUBMISSION_NOT_FOUND", "Submission not found.");

    const isAdmin = req.user!.roles.includes(RoleName.ADMIN);
    const { isStaff } = await isCourseStaff(submission.assignment.courseId, req.user!);
    const isAssignedAssessor =
      req.user!.roles.includes(RoleName.ASSESSOR) &&
      (submission.assignedAssessorId === req.user!.id || submission.assignedAssessorId === null);

    if (!isAdmin && !isStaff && !isAssignedAssessor) {
      throw new ForbiddenError(
        "GRADING_FORBIDDEN",
        "You are not assigned to grade this submission."
      );
    }

    const rubric = submission.assignment.rubric;
    let finalScore = 0;
    const maxScore = submission.assignment.maxScore;
    let percentage = 0;
    let passed = false;
    let rubricBreakdown: unknown = null;

    if (rubric && rubric.criteria.length > 0) {
      const incoming = req.body.criteriaScores as
        | Array<{ criterionId: string; pointsAwarded: number; comment?: string }>
        | undefined;
      if (!incoming || incoming.length !== rubric.criteria.length) {
        throw new BadRequestError(
          "RUBRIC_SCORES_REQUIRED",
          `Provide scores for all ${rubric.criteria.length} rubric criteria.`
        );
      }

      const criterionMap = new Map(rubric.criteria.map((c) => [c.id, c]));
      const criteriaInputs = incoming.map((item) => {
        const criterion = criterionMap.get(item.criterionId);
        if (!criterion) {
          throw new BadRequestError(
            "INVALID_CRITERION",
            `Criterion ${item.criterionId} does not belong to this assignment rubric.`
          );
        }
        if (item.pointsAwarded > criterion.maxPoints) {
          throw new BadRequestError(
            "SCORE_EXCEEDS_MAX",
            `Awarded points (${item.pointsAwarded}) cannot exceed criterion maximum (${criterion.maxPoints}).`
          );
        }
        return {
          criterion_id: criterion.id,
          title: criterion.title,
          max_points: criterion.maxPoints,
          weight: criterion.weight,
          points_awarded: item.pointsAwarded
        };
      });

      const passingPct = (submission.assignment.passingScore / maxScore) * 100;
      const aggregated = await analyticsClient.aggregateRubric(
        {
          submission_id: submissionId,
          passing_score_pct: passingPct,
          assignment_max_score: maxScore,
          criteria: criteriaInputs
        },
        res.locals.correlationId
      );

      finalScore = aggregated.scaled_score;
      percentage = aggregated.percentage;
      passed = aggregated.passed;
      rubricBreakdown = aggregated.breakdown;
    } else {
      if (req.body.directScore === undefined) {
        throw new BadRequestError("SCORE_REQUIRED", "Provide directScore when no rubric is configured.");
      }
      if (req.body.directScore > maxScore) {
        throw new BadRequestError(
          "SCORE_EXCEEDS_MAX",
          `Score (${req.body.directScore}) cannot exceed assignment maxScore (${maxScore}).`
        );
      }
      finalScore = req.body.directScore;
      percentage = Math.round((finalScore / maxScore) * 10000) / 100;
      passed = finalScore >= submission.assignment.passingScore;
    }

    const result = await prisma.$transaction(async (tx) => {
      if (req.body.criteriaScores) {
        for (const cs of req.body.criteriaScores as Array<{
          criterionId: string;
          pointsAwarded: number;
          comment?: string;
        }>) {
          await tx.rubricScore.upsert({
            where: {
              submissionId_criterionId: { submissionId, criterionId: cs.criterionId }
            },
            create: {
              submissionId,
              criterionId: cs.criterionId,
              pointsAwarded: cs.pointsAwarded,
              comment: cs.comment,
              scoredById: req.user!.id
            },
            update: {
              pointsAwarded: cs.pointsAwarded,
              comment: cs.comment,
              scoredById: req.user!.id
            }
          });
        }
      }

      const existingGrade = submission.grades[0];
      const grade = existingGrade
        ? await tx.grade.update({
            where: { id: existingGrade.id },
            data: {
              score: finalScore,
              maxScore,
              percentage,
              passed,
              gradedById: req.user!.id,
              status: GradeStatus.RE_EVALUATED,
              gradedAt: new Date()
            }
          })
        : await tx.grade.create({
            data: {
              enrollmentId: submission.enrollmentId,
              userId: submission.userId,
              courseId: submission.assignment.courseId,
              sourceType: GradeSourceType.ASSIGNMENT,
              submissionId,
              score: finalScore,
              maxScore,
              percentage,
              passed,
              gradedById: req.user!.id,
              status: GradeStatus.FINAL
            }
          });

      const feedback = await tx.feedback.create({
        data: {
          submissionId,
          authorId: req.user!.id,
          summary: req.body.feedbackSummary,
          strengths: req.body.strengths,
          improvements: req.body.improvements,
          isPublished: true
        }
      });

      await tx.assignmentSubmission.update({
        where: { id: submissionId },
        data: {
          status: SubmissionStatus.GRADED,
          assignedAssessorId: submission.assignedAssessorId ?? req.user!.id
        }
      });

      const courseProgress = await recomputeCourseProgress(submission.enrollmentId, tx);

      await recordAuditLog(
        {
          actorId: req.user!.id,
          action: existingGrade ? "ASSIGNMENT_RE_GRADED" : "ASSIGNMENT_GRADED",
          resourceType: "AssignmentSubmission",
          resourceId: submissionId,
          requestId: res.locals.requestId,
          afterJson: { score: finalScore, percentage, passed }
        },
        tx
      );

      await recordOutboxEvent(
        {
          aggregateType: "AssignmentSubmission",
          aggregateId: submissionId,
          eventType: "EMAIL_GRADE_PUBLISHED",
          idempotencyKey: `grade-pub:${submissionId}:${grade.updatedAt.getTime()}`,
          payload: {
            userId: submission.userId,
            email: submission.learner.email,
            fullName: submission.learner.fullName,
            assignmentTitle: submission.assignment.title,
            score: finalScore,
            maxScore,
            percentage,
            passed
          }
        },
        tx
      );

      return { grade, feedback, courseProgress, rubricBreakdown };
    });

    sendSuccess(res, result);
  })
);

router.get(
  "/submissions/:id/feedback",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const submission = await prisma.assignmentSubmission.findUnique({
      where: { id: req.params.id! },
      include: {
        assignment: true,
        rubricScores: { include: { criterion: true } },
        feedbackEntries: { orderBy: { createdAt: "desc" }, include: { author: { select: { id: true, fullName: true } } } },
        grades: true
      }
    });
    if (!submission) throw new NotFoundError("SUBMISSION_NOT_FOUND", "Submission not found.");

    const isOwner = submission.userId === req.user!.id;
    const isAssessor = submission.assignedAssessorId === req.user!.id;
    const { isStaff } = await isCourseStaff(submission.assignment.courseId, req.user!);
    if (!isOwner && !isAssessor && !isStaff) {
      throw new ForbiddenError("FORBIDDEN", "Cannot view feedback for another learner's submission.");
    }

    sendSuccess(res, {
      submissionId: submission.id,
      status: submission.status,
      grades: submission.grades,
      rubricScores: submission.rubricScores,
      feedback: submission.feedbackEntries
    });
  })
);

router.get(
  "/grades/me",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const grades = await prisma.grade.findMany({
      where: { userId: req.user!.id },
      orderBy: { gradedAt: "desc" },
      include: {
        course: { select: { id: true, title: true, slug: true } },
        submission: {
          select: {
            id: true,
            assignment: { select: { id: true, title: true } },
            feedbackEntries: { select: { id: true, summary: true, strengths: true, improvements: true } }
          }
        },
        assessmentResult: {
          select: {
            id: true,
            attempt: {
              select: {
                id: true,
                attemptNumber: true,
                assessmentVersion: { select: { title: true, assessmentId: true } }
              }
            }
          }
        }
      }
    });
    sendSuccess(res, grades);
  })
);

export const gradingRouter = router;
