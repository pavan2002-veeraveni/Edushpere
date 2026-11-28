import { Request, Response, Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../common/asyncHandler.js";
import { ForbiddenError, NotFoundError } from "../../common/errors.js";
import { sendSuccess } from "../../common/response.js";
import { prisma } from "../../database/prisma.js";
import { requireAuth } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { isCourseStaff } from "../courses/courses.service.js";
import { recordLessonProgress } from "./progress.service.js";

const router = Router();

const progressUpdateSchema = z.object({
  watchSeconds: z.number().int().min(0).max(86400).optional(),
  lastPositionSeconds: z.number().int().min(0).max(86400).optional(),
  completed: z.boolean().optional()
});

router.get(
  "/courses/:courseId/progress",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const courseId = req.params.courseId!;
    const targetUserId =
      typeof req.query.userId === "string" ? req.query.userId : req.user!.id;

    if (targetUserId !== req.user!.id) {
      const { isStaff } = await isCourseStaff(courseId, req.user!);
      if (!isStaff) {
        throw new ForbiddenError("FORBIDDEN", "Cannot inspect another learner's progress.");
      }
    }

    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_courseId: { userId: targetUserId, courseId } },
      include: {
        courseProgress: true,
        lessonProgress: true,
        course: {
          include: {
            topics: {
              orderBy: { sortOrder: "asc" },
              include: {
                lessons: {
                  orderBy: { sortOrder: "asc" },
                  select: { id: true, title: true, sortOrder: true, isRequired: true, isPreview: true }
                }
              }
            }
          }
        }
      }
    });

    if (!enrollment) {
      throw new NotFoundError("ENROLLMENT_NOT_FOUND", "Enrollment not found for this course.");
    }

    const completedSet = new Set(
      enrollment.lessonProgress
        .filter((lp) => lp.status === "COMPLETED")
        .map((lp) => lp.lessonId)
    );

    let priorCompleted = true;
    const lessonStates = enrollment.course.topics.flatMap((topic) =>
      topic.lessons.map((lesson) => {
        const unlocked =
          !enrollment.course.requireSequential || lesson.isPreview || priorCompleted;
        const completed = completedSet.has(lesson.id);
        if (lesson.isRequired && !completed) {
          priorCompleted = false;
        }
        return {
          lessonId: lesson.id,
          topicId: topic.id,
          title: lesson.title,
          unlocked,
          completed
        };
      })
    );

    sendSuccess(res, {
      enrollmentId: enrollment.id,
      status: enrollment.status,
      courseProgress: enrollment.courseProgress,
      lessonProgress: enrollment.lessonProgress,
      lessonStates
    });
  })
);

router.post(
  "/lessons/:lessonId/progress",
  requireAuth,
  validateBody(progressUpdateSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const result = await recordLessonProgress({
      lessonId: req.params.lessonId!,
      userId: req.user!.id,
      ...req.body
    });
    sendSuccess(res, result);
  })
);

router.get(
  "/progress/me",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const enrollments = await prisma.enrollment.findMany({
      where: { userId: req.user!.id },
      include: {
        course: { select: { id: true, title: true, slug: true } },
        courseProgress: true
      }
    });
    sendSuccess(res, enrollments);
  })
);

export const progressRouter = router;
