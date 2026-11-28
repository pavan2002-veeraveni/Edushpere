import { CourseStatus, Prisma, RoleName } from "@prisma/client";
import { Request, Response, Router } from "express";
import fs from "fs/promises";
import path from "path";
import { v4 as uuidv4 } from "uuid";
import { z } from "zod";
import { asyncHandler } from "../../common/asyncHandler.js";
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError
} from "../../common/errors.js";
import { sendSuccess } from "../../common/response.js";
import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { requireAuth, requireRoles } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { QUEUE_NAMES, enqueueJob } from "../../queues/queueManager.js";
import { createHmacSignature, verifyHmacSignature } from "../../utils/crypto.js";
import { recordAuditLog } from "../audit/audit.service.js";
import { enrollLearnerInCourse } from "../enrollments/enrollments.service.js";
import {
  readPrivateObject,
  verifySignedFileToken,
  verifySignedVideoToken
} from "./storage.service.js";

const router = Router();

const checkoutSchema = z.object({
  courseId: z.string().uuid(),
  cohortCode: z.string().max(64).optional()
});

const webhookBodySchema = z.object({
  eventId: z.string().min(4).max(120),
  eventType: z.enum(["PAYMENT_SUCCEEDED", "PAYMENT_FAILED"]),
  userId: z.string().uuid(),
  courseId: z.string().uuid(),
  cohortCode: z.string().optional(),
  amountCents: z.number().int().nonnegative()
});

router.get(
  "/status",
  requireAuth,
  requireRoles(RoleName.ADMIN, RoleName.INSTRUCTOR),
  asyncHandler(async (_req: Request, res: Response) => {
    const configs = await prisma.integrationConfig.findMany({ orderBy: { provider: "asc" } });
    sendSuccess(res, configs);
  })
);

router.get(
  "/files/download",
  asyncHandler(async (req: Request, res: Response) => {
    const token = typeof req.query.token === "string" ? req.query.token : "";
    const claims = verifySignedFileToken(token);
    if (!claims) {
      throw new UnauthorizedError("INVALID_FILE_TOKEN", "Signed file URL is invalid or expired.");
    }

    try {
      const { buffer, fullPath } = await readPrivateObject(claims.resource);
      const fileName = path.basename(fullPath).replace(/^[0-9a-f-]{36}_/, "");
      res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.send(buffer);
    } catch {
      throw new NotFoundError("FILE_NOT_FOUND", "Stored object does not exist.");
    }
  })
);

router.get(
  "/video/stream/:lessonId",
  asyncHandler(async (req: Request, res: Response) => {
    const lessonId = req.params.lessonId!;
    const token = typeof req.query.token === "string" ? req.query.token : "";
    const claims = verifySignedVideoToken(token);

    if (!claims || claims.resource !== `video:${lessonId}`) {
      throw new UnauthorizedError(
        "INVALID_VIDEO_TOKEN",
        "Video playback token is missing, invalid, or expired."
      );
    }

    const lesson = await prisma.lesson.findUnique({
      where: { id: lessonId },
      include: { topic: { include: { course: true } } }
    });
    if (!lesson || !lesson.videoAssetKey) {
      throw new NotFoundError("VIDEO_NOT_FOUND", "Video asset not configured for this lesson.");
    }

    // Double-check enrollment / preview / staff status even with token
    if (!lesson.isPreview) {
      const staff = await prisma.user.findFirst({
        where: {
          id: claims.sub,
          OR: [
            { userRoles: { some: { role: { name: RoleName.ADMIN } } } },
            { courseAuthors: { some: { courseId: lesson.topic.courseId } } },
            { courseInstructors: { some: { courseId: lesson.topic.courseId } } }
          ]
        }
      });
      if (!staff) {
        const enrollment = await prisma.enrollment.findUnique({
          where: {
            userId_courseId: { userId: claims.sub, courseId: lesson.topic.courseId }
          }
        });
        if (!enrollment || !["ACTIVE", "COMPLETED"].includes(enrollment.status)) {
          throw new ForbiddenError("VIDEO_ACCESS_DENIED", "Active enrollment required for playback.");
        }
      }
    }

    // Serve sandbox WebVTT / JSON manifest or stored private video object
    if (lesson.videoAssetKey.startsWith("sandbox://")) {
      res.json({
        mode: "SANDBOX_STREAM",
        lessonId: lesson.id,
        title: lesson.title,
        assetKey: lesson.videoAssetKey,
        durationSeconds: lesson.durationSeconds,
        captions: [
          { start: 0, end: 5, text: `Welcome to ${lesson.title}` },
          { start: 5, end: 15, text: "Interactive EduSphere Sandbox Video Stream" }
        ]
      });
      return;
    }

    try {
      const { buffer } = await readPrivateObject(lesson.videoAssetKey);
      res.setHeader("Content-Type", "video/mp4");
      res.setHeader("Accept-Ranges", "bytes");
      res.send(buffer);
    } catch {
      throw new NotFoundError("VIDEO_ASSET_MISSING", "Video stream file could not be loaded.");
    }
  })
);

router.post(
  "/payments/checkout",
  requireAuth,
  validateBody(checkoutSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const course = await prisma.course.findFirst({
      where: { id: req.body.courseId, deletedAt: null, status: CourseStatus.PUBLISHED }
    });
    if (!course) {
      throw new NotFoundError("COURSE_NOT_FOUND", "Published course not found.");
    }
    if (course.priceCents <= 0) {
      throw new BadRequestError("FREE_COURSE", "This course is free; enroll directly without checkout.");
    }

    const sessionId = `pay_sbx_${uuidv4().replace(/-/g, "").slice(0, 18)}`;
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const webhookPayload = {
      eventId: sessionId,
      eventType: "PAYMENT_SUCCEEDED" as const,
      userId: req.user!.id,
      courseId: course.id,
      cohortCode: req.body.cohortCode ?? "COHORT-2026-Q4",
      amountCents: course.priceCents
    };
    const signedBody = `${timestamp}.${JSON.stringify(webhookPayload)}`;
    const signature = createHmacSignature(signedBody, env.PAYMENT_WEBHOOK_SECRET);

    await recordAuditLog({
      actorId: req.user!.id,
      action: "SANDBOX_CHECKOUT_CREATED",
      resourceType: "Course",
      resourceId: course.id,
      requestId: res.locals.requestId,
      afterJson: { sessionId, amountCents: course.priceCents }
    });

    sendSuccess(
      res,
      {
        mode: "SANDBOX",
        checkoutId: sessionId,
        amountCents: course.priceCents,
        currency: course.currency,
        courseTitle: course.title,
        // Returned exclusively in sandbox mode so the frontend/test client can trigger deterministic webhook settlement
        sandboxWebhookSimulation: {
          payload: webhookPayload,
          signatureHeader: `t=${timestamp},v1=${signature}`
        }
      },
      201
    );
  })
);

router.post(
  "/payments/webhook",
  validateBody(webhookBodySchema),
  asyncHandler(async (req: Request, res: Response) => {
    const sigHeader = req.header("x-edusphere-signature") ?? "";
    const parts = Object.fromEntries(
      sigHeader.split(",").map((segment) => {
        const [k, v] = segment.split("=");
        return [k?.trim(), v?.trim()];
      })
    );
    const timestamp = parts.t;
    const v1 = parts.v1;

    if (!timestamp || !v1) {
      throw new UnauthorizedError("MISSING_WEBHOOK_SIGNATURE", "Missing X-EduSphere-Signature header.");
    }

    const ageSeconds = Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp));
    if (!Number.isFinite(ageSeconds) || ageSeconds > 300) {
      throw new UnauthorizedError("WEBHOOK_TIMESTAMP_EXPIRED", "Webhook timestamp outside 5-minute window.");
    }

    const signedString = `${timestamp}.${JSON.stringify(req.body)}`;
    const valid = verifyHmacSignature(signedString, env.PAYMENT_WEBHOOK_SECRET, v1);
    if (!valid) {
      await prisma.webhookEvent
        .create({
          data: {
            provider: "PAYMENT_SANDBOX",
            externalEventId: `${req.body.eventId}:invalid:${Date.now()}`,
            eventType: req.body.eventType,
            signatureValid: false,
            status: "REJECTED",
            payloadJson: req.body as Prisma.InputJsonValue
          }
        })
        .catch(() => {});
      throw new UnauthorizedError("INVALID_WEBHOOK_SIGNATURE", "Webhook signature verification failed.");
    }

    const existing = await prisma.webhookEvent.findUnique({
      where: {
        provider_externalEventId: {
          provider: "PAYMENT_SANDBOX",
          externalEventId: req.body.eventId
        }
      }
    });

    if (existing) {
      sendSuccess(res, { received: true, idempotentDuplicate: true, status: existing.status });
      return;
    }

    const eventRecord = await prisma.webhookEvent.create({
      data: {
        provider: "PAYMENT_SANDBOX",
        externalEventId: req.body.eventId,
        eventType: req.body.eventType,
        signatureValid: true,
        status: req.body.eventType === "PAYMENT_SUCCEEDED" ? "PROCESSED" : "FAILED",
        payloadJson: req.body as Prisma.InputJsonValue,
        processedAt: new Date()
      }
    });

    let enrollmentResult = null;
    if (req.body.eventType === "PAYMENT_SUCCEEDED") {
      try {
        enrollmentResult = await enrollLearnerInCourse(
          {
            userId: req.body.userId,
            courseId: req.body.courseId,
            cohortCode: req.body.cohortCode,
            paymentRef: req.body.eventId
          },
          res.locals.requestId
        );
      } catch {
        // Already enrolled is idempotent for webhook delivery
      }
      await enqueueJob(
        QUEUE_NAMES.INTEGRATION_WEBHOOKS,
        "payment-settled",
        { webhookEventId: eventRecord.id, externalEventId: req.body.eventId },
        { idempotencyKey: `webhook:${req.body.eventId}` }
      );
    }

    sendSuccess(res, {
      received: true,
      webhookEventId: eventRecord.id,
      status: eventRecord.status,
      enrollmentCreated: Boolean(enrollmentResult)
    });
  })
);

router.get(
  "/sandbox-mail",
  requireAuth,
  requireRoles(RoleName.ADMIN),
  asyncHandler(async (_req: Request, res: Response) => {
    const mailDir = path.isAbsolute(env.SANDBOX_MAIL_DIR)
      ? env.SANDBOX_MAIL_DIR
      : path.resolve(process.cwd(), env.SANDBOX_MAIL_DIR);
    try {
      const files = await fs.readdir(mailDir);
      const recent = files.sort().reverse().slice(0, 20);
      sendSuccess(res, { directory: mailDir, files: recent });
    } catch {
      sendSuccess(res, { directory: mailDir, files: [] });
    }
  })
);

export const integrationsRouter = router;
