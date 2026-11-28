import { Request, Response, Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../common/asyncHandler.js";
import { NotFoundError } from "../../common/errors.js";
import { sendSuccess } from "../../common/response.js";
import { prisma } from "../../database/prisma.js";
import { authenticateOptional, requireAuth } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { assertCanManageCourse } from "../courses/courses.service.js";

const router = Router();

const createTopicSchema = z.object({
  title: z.string().min(2).max(200),
  description: z.string().max(1000).optional(),
  sortOrder: z.number().int().positive().optional(),
  isPublished: z.boolean().optional()
});

const updateTopicSchema = createTopicSchema.partial();

router.get(
  "/courses/:courseId/topics",
  authenticateOptional,
  asyncHandler(async (req: Request, res: Response) => {
    const courseId = req.params.courseId!;
    const topics = await prisma.topic.findMany({
      where: { courseId },
      orderBy: { sortOrder: "asc" },
      include: {
        lessons: {
          orderBy: { sortOrder: "asc" },
          select: {
            id: true,
            title: true,
            lessonType: true,
            durationSeconds: true,
            sortOrder: true,
            isRequired: true,
            isPreview: true,
            isPublished: true
          }
        }
      }
    });
    sendSuccess(res, topics);
  })
);

router.post(
  "/courses/:courseId/topics",
  requireAuth,
  validateBody(createTopicSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const courseId = req.params.courseId!;
    await assertCanManageCourse(courseId, req.user!);

    const topic = await prisma.$transaction(async (tx) => {
      const last = await tx.topic.findFirst({
        where: { courseId },
        orderBy: { sortOrder: "desc" }
      });
      const sortOrder = req.body.sortOrder ?? (last?.sortOrder ?? 0) + 1;
      const created = await tx.topic.create({
        data: {
          courseId,
          title: req.body.title,
          description: req.body.description,
          sortOrder,
          isPublished: req.body.isPublished ?? true
        }
      });
      await tx.courseChangeHistory.create({
        data: {
          courseId,
          versionNumber: 1,
          actorId: req.user!.id,
          changeType: "TOPIC_CREATED",
          summary: `Added topic '${created.title}'`
        }
      });
      return created;
    });
    sendSuccess(res, topic, 201);
  })
);

router.patch(
  "/topics/:id",
  requireAuth,
  validateBody(updateTopicSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const topicId = req.params.id!;
    const existing = await prisma.topic.findUnique({ where: { id: topicId } });
    if (!existing) throw new NotFoundError("TOPIC_NOT_FOUND", "Topic not found.");
    await assertCanManageCourse(existing.courseId, req.user!);

    const updated = await prisma.topic.update({
      where: { id: topicId },
      data: req.body
    });
    sendSuccess(res, updated);
  })
);

export const topicsRouter = router;
