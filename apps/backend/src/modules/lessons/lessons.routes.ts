import { LessonType, Prisma } from "@prisma/client";
import { Request, Response, Router } from "express";
import multer from "multer";
import { z } from "zod";
import { asyncHandler } from "../../common/asyncHandler.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../common/errors.js";
import { sendSuccess } from "../../common/response.js";
import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { requireAuth } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { assertCanManageCourse, isCourseStaff } from "../courses/courses.service.js";
import {
  createSignedFileUrl,
  createSignedVideoToken,
  savePrivateObject
} from "../integrations/storage.service.js";

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_UPLOAD_BYTES }
});

const createLessonSchema = z.object({
  title: z.string().min(2).max(200),
  lessonType: z.nativeEnum(LessonType).optional(),
  contentMarkdown: z.string().max(30000).optional(),
  videoAssetKey: z.string().max(300).optional(),
  durationSeconds: z.number().int().positive().max(36000).optional(),
  sortOrder: z.number().int().positive().optional(),
  isRequired: z.boolean().optional(),
  isPreview: z.boolean().optional(),
  isPublished: z.boolean().optional(),
  resources: z
    .array(
      z.object({
        title: z.string().min(1).max(200),
        resourceType: z.string().min(1).max(50),
        url: z.string().url()
      })
    )
    .optional()
});

const updateLessonSchema = createLessonSchema.partial();

export async function assertLessonAccessible(lessonId: string, userId: string, isStaff: boolean) {
  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonId },
    include: {
      topic: { include: { course: true } },
      resources: true,
      attachments: true
    }
  });
  if (!lesson) {
    throw new NotFoundError("LESSON_NOT_FOUND", "Lesson not found.");
  }

  if (isStaff) {
    return { lesson, enrollment: null };
  }

  if (lesson.topic.course.status !== "PUBLISHED") {
    throw new ForbiddenError("COURSE_NOT_PUBLISHED", "Course is not published.");
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_courseId: { userId, courseId: lesson.topic.courseId } }
  });

  if (!lesson.isPreview) {
    if (!enrollment || !["ACTIVE", "COMPLETED"].includes(enrollment.status)) {
      throw new ForbiddenError("ENROLLMENT_REQUIRED", "Active enrollment is required to access this lesson.");
    }

    if (lesson.topic.course.requireSequential) {
      const orderedLessons = await prisma.lesson.findMany({
        where: {
          topic: { courseId: lesson.topic.courseId },
          isRequired: true,
          isPublished: true
        },
        include: { topic: { select: { sortOrder: true } } },
        orderBy: [{ topic: { sortOrder: "asc" } }, { sortOrder: "asc" }]
      });

      const targetIndex = orderedLessons.findIndex((item) => item.id === lesson.id);
      if (targetIndex > 0) {
        const priorIds = orderedLessons.slice(0, targetIndex).map((item) => item.id);
        const completedCount = await prisma.lessonProgress.count({
          where: {
            enrollmentId: enrollment.id,
            lessonId: { in: priorIds },
            status: "COMPLETED"
          }
        });
        if (completedCount < priorIds.length) {
          throw new ForbiddenError(
            "LESSON_LOCKED",
            "Complete all previous required lessons before accessing this lesson."
          );
        }
      }
    }
  }

  return { lesson, enrollment };
}

router.get(
  "/topics/:topicId/lessons",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const topicId = req.params.topicId!;
    const topic = await prisma.topic.findUnique({ where: { id: topicId } });
    if (!topic) throw new NotFoundError("TOPIC_NOT_FOUND", "Topic not found.");

    const { isStaff } = await isCourseStaff(topic.courseId, req.user!);
    if (!isStaff) {
      const enrollment = await prisma.enrollment.findUnique({
        where: { userId_courseId: { userId: req.user!.id, courseId: topic.courseId } }
      });
      if (!enrollment || !["ACTIVE", "COMPLETED"].includes(enrollment.status)) {
        throw new ForbiddenError("ENROLLMENT_REQUIRED", "Enroll in the course to inspect lessons.");
      }
    }

    const lessons = await prisma.lesson.findMany({
      where: { topicId },
      orderBy: { sortOrder: "asc" },
      include: { resources: true, attachments: true }
    });
    sendSuccess(res, lessons);
  })
);

router.post(
  "/topics/:topicId/lessons",
  requireAuth,
  validateBody(createLessonSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const topicId = req.params.topicId!;
    const topic = await prisma.topic.findUnique({ where: { id: topicId } });
    if (!topic) throw new NotFoundError("TOPIC_NOT_FOUND", "Topic not found.");
    await assertCanManageCourse(topic.courseId, req.user!);

    const { resources, ...lessonFields } = req.body;
    const lesson = await prisma.$transaction(async (tx) => {
      const last = await tx.lesson.findFirst({
        where: { topicId },
        orderBy: { sortOrder: "desc" }
      });
      const sortOrder = lessonFields.sortOrder ?? (last?.sortOrder ?? 0) + 1;
      const created = await tx.lesson.create({
        data: {
          topicId,
          title: lessonFields.title,
          lessonType: lessonFields.lessonType ?? "TEXT",
          contentMarkdown: lessonFields.contentMarkdown,
          videoAssetKey: lessonFields.videoAssetKey,
          durationSeconds: lessonFields.durationSeconds ?? 300,
          sortOrder,
          isRequired: lessonFields.isRequired ?? true,
          isPreview: lessonFields.isPreview ?? false,
          isPublished: lessonFields.isPublished ?? true,
          ...(resources?.length
            ? {
                resources: {
                  create: resources.map((r: { title: string; resourceType: string; url: string }) => ({
                    title: r.title,
                    resourceType: r.resourceType,
                    url: r.url
                  }))
                }
              }
            : {})
        },
        include: { resources: true }
      });
      await tx.courseChangeHistory.create({
        data: {
          courseId: topic.courseId,
          versionNumber: 1,
          actorId: req.user!.id,
          changeType: "LESSON_CREATED",
          summary: `Added lesson '${created.title}'`
        }
      });
      return created;
    });

    sendSuccess(res, lesson, 201);
  })
);

router.get(
  "/lessons/:id",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const lessonId = req.params.id!;
    const existing = await prisma.lesson.findUnique({
      where: { id: lessonId },
      include: { topic: true }
    });
    if (!existing) throw new NotFoundError("LESSON_NOT_FOUND", "Lesson not found.");

    const { isStaff } = await isCourseStaff(existing.topic.courseId, req.user!);
    const { lesson, enrollment } = await assertLessonAccessible(lessonId, req.user!.id, isStaff);

    let progress = null;
    if (enrollment) {
      progress = await prisma.lessonProgress.findUnique({
        where: { enrollmentId_lessonId: { enrollmentId: enrollment.id, lessonId: lesson.id } }
      });
    }

    const playbackToken = lesson.videoAssetKey
      ? createSignedVideoToken(lesson.id, req.user!.id, 1800)
      : null;

    const attachmentsWithUrls = lesson.attachments.map((att) => ({
      id: att.id,
      fileName: att.fileName,
      mimeType: att.mimeType,
      sizeBytes: att.sizeBytes,
      downloadUrl: createSignedFileUrl(att.storageKey, req.user!.id, 900)
    }));

    sendSuccess(res, {
      ...lesson,
      attachments: attachmentsWithUrls,
      videoStreamUrl: playbackToken
        ? `${env.API_BASE_URL}/integrations/video/stream/${lesson.id}?token=${encodeURIComponent(playbackToken)}`
        : null,
      progress
    });
  })
);

router.patch(
  "/lessons/:id",
  requireAuth,
  validateBody(updateLessonSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const lessonId = req.params.id!;
    const existing = await prisma.lesson.findUnique({
      where: { id: lessonId },
      include: { topic: true }
    });
    if (!existing) throw new NotFoundError("LESSON_NOT_FOUND", "Lesson not found.");
    await assertCanManageCourse(existing.topic.courseId, req.user!);

    const updateData = { ...req.body };
    delete updateData.resources;
    const updated = await prisma.lesson.update({
      where: { id: lessonId },
      data: updateData as Prisma.LessonUpdateInput
    });
    sendSuccess(res, updated);
  })
);

router.post(
  "/lessons/:id/attachments",
  requireAuth,
  upload.single("file"),
  asyncHandler(async (req: Request, res: Response) => {
    const lessonId = req.params.id!;
    const existing = await prisma.lesson.findUnique({
      where: { id: lessonId },
      include: { topic: true }
    });
    if (!existing) throw new NotFoundError("LESSON_NOT_FOUND", "Lesson not found.");
    await assertCanManageCourse(existing.topic.courseId, req.user!);
    if (!req.file) {
      throw new BadRequestError("MISSING_FILE", "Attachment file is required.");
    }

    const stored = await savePrivateObject({
      folder: "attachments",
      originalName: req.file.originalname,
      buffer: req.file.buffer
    });

    const attachment = await prisma.lessonAttachment.create({
      data: {
        lessonId,
        fileName: req.file.originalname,
        mimeType: req.file.mimetype,
        sizeBytes: stored.sizeBytes,
        storageKey: stored.storageKey,
        checksumSha256: stored.checksumSha256
      }
    });

    sendSuccess(
      res,
      {
        ...attachment,
        downloadUrl: createSignedFileUrl(attachment.storageKey, req.user!.id, 900)
      },
      201
    );
  })
);

export const lessonsRouter = router;
