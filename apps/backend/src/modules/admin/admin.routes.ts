import { RoleName } from "@prisma/client";
import { Request, Response, Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../common/asyncHandler.js";
import { BadRequestError, NotFoundError } from "../../common/errors.js";
import { parsePagination, sendSuccess } from "../../common/response.js";
import { prisma } from "../../database/prisma.js";
import { requireAuth, requireRoles } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { QUEUE_NAMES, QueueName, enqueueJob } from "../../queues/queueManager.js";
import { analyticsClient } from "../../utils/analyticsClient.js";
import { recordAuditLog } from "../audit/audit.service.js";
import { assertCanManageCourse } from "../courses/courses.service.js";

const router = Router();

const csvImportSchema = z.object({
  importType: z.enum(["QUESTIONS", "ENROLLMENTS", "LESSONS"]),
  csvContent: z.string().min(5).max(500000)
});

router.get(
  "/admin/audit-logs",
  requireAuth,
  requireRoles(RoleName.ADMIN),
  asyncHandler(async (req: Request, res: Response) => {
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const action = typeof req.query.action === "string" ? req.query.action : undefined;
    const where = action ? { action: { contains: action, mode: "insensitive" as const } } : {};

    const [total, logs] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        include: { actor: { select: { id: true, fullName: true, email: true } } }
      })
    ]);

    sendSuccess(res, logs, 200, {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit))
    });
  })
);

router.get(
  "/admin/jobs",
  requireAuth,
  requireRoles(RoleName.ADMIN),
  asyncHandler(async (_req: Request, res: Response) => {
    const [jobs, outbox] = await Promise.all([
      prisma.backgroundJobRecord.findMany({
        orderBy: { createdAt: "desc" },
        take: 50
      }),
      prisma.outboxEvent.findMany({
        orderBy: { createdAt: "desc" },
        take: 30
      })
    ]);
    sendSuccess(res, { jobs, outbox });
  })
);

router.post(
  "/admin/jobs/:jobId/retry",
  requireAuth,
  requireRoles(RoleName.ADMIN),
  asyncHandler(async (req: Request, res: Response) => {
    const record = await prisma.backgroundJobRecord.findUnique({
      where: { jobId: req.params.jobId! }
    });
    if (!record) throw new NotFoundError("JOB_NOT_FOUND", "Background job record not found.");

    const retryId = `${record.jobId}:retry:${Date.now()}`;
    await enqueueJob(
      record.queueName as QueueName,
      record.jobName,
      (record.payloadJson as Record<string, unknown>) ?? {},
      { idempotencyKey: retryId }
    );

    await recordAuditLog({
      actorId: req.user!.id,
      action: "BACKGROUND_JOB_RETRIED",
      resourceType: "BackgroundJobRecord",
      resourceId: record.id,
      requestId: res.locals.requestId,
      afterJson: { originalJobId: record.jobId, retryJobId: retryId }
    });

    sendSuccess(res, { retried: true, retryJobId: retryId });
  })
);

router.post(
  "/imports/courses/:courseId/csv",
  requireAuth,
  requireRoles(RoleName.COURSE_AUTHOR, RoleName.INSTRUCTOR, RoleName.ADMIN),
  validateBody(csvImportSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const courseId = req.params.courseId!;
    await assertCanManageCourse(courseId, req.user!);

    const validation = await analyticsClient.validateCsv(
      {
        import_type: req.body.importType,
        csv_content: req.body.csvContent
      },
      res.locals.correlationId
    );

    if (!validation.valid) {
      throw new BadRequestError("CSV_VALIDATION_FAILED", "CSV import contains validation errors.", validation);
    }

    const jobId = await enqueueJob(
      QUEUE_NAMES.CSV_IMPORT,
      `csv-import-${req.body.importType.toLowerCase()}`,
      {
        courseId,
        actorId: req.user!.id,
        importType: req.body.importType,
        records: validation.normalized_records
      }
    );

    sendSuccess(
      res,
      {
        valid: true,
        validRows: validation.valid_rows,
        jobId,
        preview: validation.normalized_records.slice(0, 5)
      },
      202
    );
  })
);

export const adminRouter = router;
