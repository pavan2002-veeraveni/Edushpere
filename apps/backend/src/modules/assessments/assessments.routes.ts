import { QuestionType, ShowResultsPolicy } from "@prisma/client";
import { Request, Response, Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../common/asyncHandler.js";
import { ForbiddenError, NotFoundError } from "../../common/errors.js";
import { sendSuccess } from "../../common/response.js";
import { prisma } from "../../database/prisma.js";
import { requireAuth } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { assertCanManageCourse, isCourseStaff } from "../courses/courses.service.js";

const router = Router();

const createAssessmentSchema = z.object({
  topicId: z.string().uuid().optional(),
  title: z.string().min(3).max(200),
  description: z.string().max(2000).optional(),
  assessmentType: z.string().min(2).max(40).optional(),
  isRequired: z.boolean().optional(),
  instructions: z.string().max(4000).optional(),
  policy: z
    .object({
      maxAttempts: z.number().int().min(1).max(20).optional(),
      timeLimitMinutes: z.number().int().min(1).max(360).nullable().optional(),
      passingScorePct: z.number().min(1).max(100).optional(),
      dueAt: z.string().datetime().nullable().optional(),
      allowLateSubmission: z.boolean().optional(),
      shuffleQuestions: z.boolean().optional(),
      showCorrectAfterSubmit: z.boolean().optional(),
      showResultsPolicy: z.nativeEnum(ShowResultsPolicy).optional(),
      requireSequentialLessons: z.boolean().optional()
    })
    .optional()
});

const addQuestionsSchema = z.object({
  questions: z
    .array(
      z.object({
        prompt: z.string().min(3).max(2000),
        questionType: z.nativeEnum(QuestionType),
        points: z.number().positive().max(1000).default(10),
        explanation: z.string().max(2000).optional(),
        difficulty: z.string().max(32).optional(),
        options: z
          .array(
            z.object({
              label: z.string().min(1).max(10),
              optionText: z.string().min(1).max(1000),
              isCorrect: z.boolean()
            })
          )
          .min(2)
      })
    )
    .min(1)
});

router.post(
  "/courses/:courseId/assessments",
  requireAuth,
  validateBody(createAssessmentSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const courseId = req.params.courseId!;
    await assertCanManageCourse(courseId, req.user!);

    const created = await prisma.$transaction(async (tx) => {
      const assessment = await tx.assessment.create({
        data: {
          courseId,
          topicId: req.body.topicId ?? null,
          title: req.body.title,
          description: req.body.description,
          assessmentType: req.body.assessmentType ?? "QUIZ",
          isRequired: req.body.isRequired ?? true
        }
      });

      const version = await tx.assessmentVersion.create({
        data: {
          assessmentId: assessment.id,
          versionNumber: 1,
          title: assessment.title,
          instructions: req.body.instructions ?? "Answer all questions before submitting.",
          isPublished: true,
          createdById: req.user!.id
        }
      });

      await tx.assessment.update({
        where: { id: assessment.id },
        data: { activeVersionId: version.id }
      });

      const policy = await tx.assessmentPolicy.create({
        data: {
          assessmentId: assessment.id,
          maxAttempts: req.body.policy?.maxAttempts ?? 3,
          timeLimitMinutes: req.body.policy?.timeLimitMinutes ?? 30,
          passingScorePct: req.body.policy?.passingScorePct ?? 70,
          dueAt: req.body.policy?.dueAt ? new Date(req.body.policy.dueAt) : null,
          allowLateSubmission: req.body.policy?.allowLateSubmission ?? false,
          shuffleQuestions: req.body.policy?.shuffleQuestions ?? false,
          showCorrectAfterSubmit: req.body.policy?.showCorrectAfterSubmit ?? true,
          showResultsPolicy: req.body.policy?.showResultsPolicy ?? ShowResultsPolicy.IMMEDIATE,
          requireSequentialLessons: req.body.policy?.requireSequentialLessons ?? true
        }
      });

      return { ...assessment, activeVersionId: version.id, policy, activeVersion: version };
    });

    sendSuccess(res, created, 201);
  })
);

router.post(
  "/assessments/:id/questions",
  requireAuth,
  validateBody(addQuestionsSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const assessmentId = req.params.id!;
    const assessment = await prisma.assessment.findUnique({
      where: { id: assessmentId },
      include: { versions: { orderBy: { versionNumber: "desc" }, take: 1 } }
    });
    if (!assessment) throw new NotFoundError("ASSESSMENT_NOT_FOUND", "Assessment not found.");
    await assertCanManageCourse(assessment.courseId, req.user!);

    const targetVersionId = assessment.activeVersionId ?? assessment.versions[0]?.id;
    if (!targetVersionId) {
      throw new NotFoundError("VERSION_NOT_FOUND", "Assessment version not found.");
    }

    const added = await prisma.$transaction(async (tx) => {
      const lastLink = await tx.assessmentQuestion.findFirst({
        where: { assessmentVersionId: targetVersionId },
        orderBy: { sortOrder: "desc" }
      });
      let order = lastLink?.sortOrder ?? 0;

      const createdQuestions = [];
      for (const item of req.body.questions) {
        order += 1;
        const question = await tx.question.create({
          data: {
            courseId: assessment.courseId,
            prompt: item.prompt,
            questionType: item.questionType,
            points: item.points,
            explanation: item.explanation,
            difficulty: item.difficulty ?? "MEDIUM",
            options: {
              create: item.options.map(
                (opt: { label: string; optionText: string; isCorrect: boolean }, idx: number) => ({
                  label: opt.label,
                  optionText: opt.optionText,
                  isCorrect: opt.isCorrect,
                  sortOrder: idx + 1
                })
              )
            }
          },
          include: { options: { orderBy: { sortOrder: "asc" } } }
        });

        await tx.assessmentQuestion.create({
          data: {
            assessmentVersionId: targetVersionId,
            questionId: question.id,
            sortOrder: order
          }
        });
        createdQuestions.push(question);
      }
      return createdQuestions;
    });

    sendSuccess(res, added, 201);
  })
);

router.post(
  "/assessments/:id/versions",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const assessmentId = req.params.id!;
    const assessment = await prisma.assessment.findUnique({
      where: { id: assessmentId },
      include: { versions: { orderBy: { versionNumber: "desc" }, take: 1 } }
    });
    if (!assessment) throw new NotFoundError("ASSESSMENT_NOT_FOUND", "Assessment not found.");
    await assertCanManageCourse(assessment.courseId, req.user!);

    const prevVersion = assessment.versions[0];
    const nextVersionNumber = (prevVersion?.versionNumber ?? 0) + 1;

    const newVersion = await prisma.$transaction(async (tx) => {
      const version = await tx.assessmentVersion.create({
        data: {
          assessmentId,
          versionNumber: nextVersionNumber,
          title: assessment.title,
          instructions: prevVersion?.instructions ?? "Complete all questions.",
          isPublished: true,
          createdById: req.user!.id
        }
      });

      if (prevVersion) {
        const prevQuestions = await tx.assessmentQuestion.findMany({
          where: { assessmentVersionId: prevVersion.id },
          orderBy: { sortOrder: "asc" }
        });
        if (prevQuestions.length > 0) {
          await tx.assessmentQuestion.createMany({
            data: prevQuestions.map((pq) => ({
              assessmentVersionId: version.id,
              questionId: pq.questionId,
              sortOrder: pq.sortOrder,
              pointsOverride: pq.pointsOverride
            }))
          });
        }
      }

      await tx.assessment.update({
        where: { id: assessmentId },
        data: { activeVersionId: version.id }
      });

      return version;
    });

    sendSuccess(res, newVersion, 201);
  })
);

router.get(
  "/assessments/:id",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const assessmentId = req.params.id!;
    const assessment = await prisma.assessment.findUnique({
      where: { id: assessmentId },
      include: {
        policy: true,
        versions: {
          orderBy: { versionNumber: "desc" },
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
        }
      }
    });
    if (!assessment) throw new NotFoundError("ASSESSMENT_NOT_FOUND", "Assessment not found.");

    const { isStaff } = await isCourseStaff(assessment.courseId, req.user!);
    if (!isStaff) {
      const enrollment = await prisma.enrollment.findUnique({
        where: { userId_courseId: { userId: req.user!.id, courseId: assessment.courseId } }
      });
      if (!enrollment || !["ACTIVE", "COMPLETED"].includes(enrollment.status)) {
        throw new ForbiddenError("ENROLLMENT_REQUIRED", "Enroll in the course to view this assessment.");
      }
    }

    const activeVersion =
      assessment.versions.find((v) => v.id === assessment.activeVersionId) ?? assessment.versions[0];

    const attempts = await prisma.assessmentAttempt.findMany({
      where: {
        userId: req.user!.id,
        assessmentVersion: { assessmentId }
      },
      orderBy: { attemptNumber: "desc" },
      include: { result: true }
    });

    // CRITICAL SECURITY INVARIANT: Strip answer keys (isCorrect, explanation) for non-staff!
    const sanitizedQuestions = (activeVersion?.questions ?? []).map((aq) => ({
      sortOrder: aq.sortOrder,
      questionId: aq.question.id,
      prompt: aq.question.prompt,
      questionType: aq.question.questionType,
      points: aq.pointsOverride ?? aq.question.points,
      ...(isStaff ? { explanation: aq.question.explanation } : {}),
      options: aq.question.options.map((opt) => ({
        id: opt.id,
        label: opt.label,
        optionText: opt.optionText,
        sortOrder: opt.sortOrder,
        ...(isStaff ? { isCorrect: opt.isCorrect } : {})
      }))
    }));

    sendSuccess(res, {
      id: assessment.id,
      courseId: assessment.courseId,
      topicId: assessment.topicId,
      title: assessment.title,
      description: assessment.description,
      assessmentType: assessment.assessmentType,
      isRequired: assessment.isRequired,
      activeVersionId: activeVersion?.id ?? null,
      versionNumber: activeVersion?.versionNumber ?? 1,
      instructions: activeVersion?.instructions ?? null,
      policy: assessment.policy,
      questionCount: sanitizedQuestions.length,
      questions: sanitizedQuestions,
      myAttempts: attempts
    });
  })
);

export const assessmentsRouter = router;
