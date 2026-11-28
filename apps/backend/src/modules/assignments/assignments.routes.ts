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

const createAssignmentSchema = z.object({
  topicId: z.string().uuid().optional(),
  title: z.string().min(3).max(200),
  instructions: z.string().min(10).max(10000),
  dueAt: z.string().datetime().nullable().optional(),
  maxScore: z.number().positive().max(1000).optional(),
  passingScore: z.number().positive().max(1000).optional(),
  allowedMimeTypes: z.array(z.string().min(3)).min(1).optional(),
  maxFileSizeBytes: z.number().int().positive().max(50 * 1024 * 1024).optional(),
  allowResubmission: z.boolean().optional(),
  isRequired: z.boolean().optional(),
  rubric: z
    .object({
      title: z.string().min(2).max(200),
      passingPoints: z.number().min(0).optional(),
      criteria: z
        .array(
          z.object({
            title: z.string().min(2).max(200),
            description: z.string().max(1000).optional(),
            maxPoints: z.number().positive().max(1000),
            weight: z.number().positive().max(10).default(1)
          })
        )
        .min(1)
    })
    .optional()
});

router.post(
  "/courses/:courseId/assignments",
  requireAuth,
  validateBody(createAssignmentSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const courseId = req.params.courseId!;
    await assertCanManageCourse(courseId, req.user!);

    const { rubric, ...fields } = req.body;
    const created = await prisma.$transaction(async (tx) => {
      const assignment = await tx.assignment.create({
        data: {
          courseId,
          topicId: fields.topicId ?? null,
          title: fields.title,
          instructions: fields.instructions,
          dueAt: fields.dueAt ? new Date(fields.dueAt) : null,
          maxScore: fields.maxScore ?? 100,
          passingScore: fields.passingScore ?? 70,
          allowedMimeTypes: fields.allowedMimeTypes ?? [
            "application/pdf",
            "text/plain",
            "text/markdown",
            "application/zip"
          ],
          maxFileSizeBytes: fields.maxFileSizeBytes ?? 10 * 1024 * 1024,
          allowResubmission: fields.allowResubmission ?? false,
          isRequired: fields.isRequired ?? true
        }
      });

      if (rubric) {
        const totalMaxPoints = rubric.criteria.reduce(
          (acc: number, c: { maxPoints: number }) => acc + c.maxPoints,
          0
        );
        await tx.assignmentRubric.create({
          data: {
            assignmentId: assignment.id,
            title: rubric.title,
            totalMaxPoints,
            passingPoints: rubric.passingPoints ?? totalMaxPoints * 0.7,
            criteria: {
              create: rubric.criteria.map(
                (
                  c: { title: string; description?: string; maxPoints: number; weight: number },
                  idx: number
                ) => ({
                  title: c.title,
                  description: c.description,
                  maxPoints: c.maxPoints,
                  weight: c.weight ?? 1,
                  sortOrder: idx + 1
                })
              )
            }
          }
        });
      }

      return tx.assignment.findUniqueOrThrow({
        where: { id: assignment.id },
        include: { rubric: { include: { criteria: { orderBy: { sortOrder: "asc" } } } } }
      });
    });

    sendSuccess(res, created, 201);
  })
);

router.get(
  "/assignments/:id",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const assignment = await prisma.assignment.findUnique({
      where: { id: req.params.id! },
      include: {
        rubric: { include: { criteria: { orderBy: { sortOrder: "asc" } } } }
      }
    });
    if (!assignment) throw new NotFoundError("ASSIGNMENT_NOT_FOUND", "Assignment not found.");

    const { isStaff } = await isCourseStaff(assignment.courseId, req.user!);
    if (!isStaff) {
      const enrollment = await prisma.enrollment.findUnique({
        where: { userId_courseId: { userId: req.user!.id, courseId: assignment.courseId } }
      });
      if (!enrollment || !["ACTIVE", "COMPLETED"].includes(enrollment.status)) {
        throw new ForbiddenError("ENROLLMENT_REQUIRED", "Enroll in the course to view this assignment.");
      }
    }

    const mySubmissions = await prisma.assignmentSubmission.findMany({
      where: { assignmentId: assignment.id, userId: req.user!.id },
      orderBy: { attemptNumber: "desc" },
      include: {
        files: true,
        grades: true,
        feedbackEntries: { where: { isPublished: true } }
      }
    });

    sendSuccess(res, { ...assignment, mySubmissions });
  })
);

export const assignmentsRouter = router;
