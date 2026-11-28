import { Prisma, RoleName } from "@prisma/client";
import { Request, Response, Router } from "express";
import multer from "multer";
import { asyncHandler } from "../../common/asyncHandler.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError
} from "../../common/errors.js";
import { parsePagination, sendSuccess } from "../../common/response.js";
import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { requireAuth, requireRoles } from "../../middleware/auth.js";
import { analyticsClient } from "../../utils/analyticsClient.js";
import { sha256Hex } from "../../utils/crypto.js";
import { recordAuditLog, recordOutboxEvent } from "../audit/audit.service.js";
import { isCourseStaff } from "../courses/courses.service.js";
import { createSignedFileUrl, savePrivateObject } from "../integrations/storage.service.js";

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_UPLOAD_BYTES }
});

router.post(
  "/assignments/:id/submissions",
  requireAuth,
  upload.single("file"),
  asyncHandler(async (req: Request, res: Response) => {
    const assignmentId = req.params.id!;
    const assignment = await prisma.assignment.findUnique({
      where: { id: assignmentId }
    });
    if (!assignment) throw new NotFoundError("ASSIGNMENT_NOT_FOUND", "Assignment not found.");

    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_courseId: { userId: req.user!.id, courseId: assignment.courseId } }
    });
    if (!enrollment || !["ACTIVE", "COMPLETED"].includes(enrollment.status)) {
      throw new ForbiddenError("ENROLLMENT_REQUIRED", "Must be enrolled in the course to submit.");
    }

    const submissionText =
      typeof req.body?.submissionText === "string" ? req.body.submissionText.trim() : "";

    if (!req.file && !submissionText) {
      throw new BadRequestError("EMPTY_SUBMISSION", "Provide a submission file or text response.");
    }

    let validatedMeta: Record<string, unknown> | null = null;
    let storedObject: { storageKey: string; checksumSha256: string; sizeBytes: number } | null = null;

    if (req.file) {
      if (!assignment.allowedMimeTypes.includes(req.file.mimetype)) {
        throw new BadRequestError(
          "INVALID_FILE_TYPE",
          `File type '${req.file.mimetype}' is not permitted. Allowed: ${assignment.allowedMimeTypes.join(", ")}`
        );
      }
      if (req.file.size > assignment.maxFileSizeBytes) {
        throw new BadRequestError(
          "FILE_TOO_LARGE",
          `File exceeds maximum size of ${assignment.maxFileSizeBytes} bytes.`
        );
      }

      const checksum = sha256Hex(req.file.buffer);
      const metaCheck = await analyticsClient.validateAssignmentMetadata(
        {
          file_name: req.file.originalname,
          mime_type: req.file.mimetype,
          size_bytes: req.file.size,
          max_file_size_bytes: assignment.maxFileSizeBytes,
          allowed_mime_types: assignment.allowedMimeTypes,
          sha256_checksum: checksum
        },
        res.locals.correlationId
      );

      if (!metaCheck.valid) {
        throw new BadRequestError("INVALID_FILE_METADATA", metaCheck.errors.join("; "), metaCheck);
      }

      validatedMeta = metaCheck as unknown as Record<string, unknown>;
      storedObject = await savePrivateObject({
        folder: "submissions",
        originalName: metaCheck.sanitized_file_name,
        buffer: req.file.buffer
      });
    }

    const assessorCandidate = await prisma.user.findFirst({
      where: {
        status: "ACTIVE",
        userRoles: { some: { role: { name: RoleName.ASSESSOR } } }
      },
      orderBy: { createdAt: "asc" },
      select: { id: true }
    });

    const isLate = assignment.dueAt ? new Date() > assignment.dueAt : false;

    const submission = await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM enrollments WHERE id = ${enrollment.id}::uuid FOR UPDATE`;

        const existingCount = await tx.assignmentSubmission.count({
          where: { assignmentId, userId: req.user!.id }
        });

        if (existingCount > 0 && !assignment.allowResubmission) {
          throw new ConflictError(
            "DUPLICATE_SUBMISSION",
            "Resubmissions are not enabled for this assignment."
          );
        }

        const created = await tx.assignmentSubmission.create({
          data: {
            assignmentId,
            enrollmentId: enrollment.id,
            userId: req.user!.id,
            assignedAssessorId: assessorCandidate?.id ?? null,
            attemptNumber: existingCount + 1,
            submissionText: submissionText || null,
            isLate,
            status: "SUBMITTED",
            ...(storedObject && req.file
              ? {
                  files: {
                    create: {
                      fileName: req.file.originalname,
                      mimeType: req.file.mimetype,
                      sizeBytes: storedObject.sizeBytes,
                      storageKey: storedObject.storageKey,
                      checksumSha256: storedObject.checksumSha256,
                      metadataValidationJson: validatedMeta as Prisma.InputJsonValue
                    }
                  }
                }
              : {})
          },
          include: { files: true }
        });

        await recordAuditLog(
          {
            actorId: req.user!.id,
            action: "ASSIGNMENT_SUBMITTED",
            resourceType: "AssignmentSubmission",
            resourceId: created.id,
            requestId: res.locals.requestId,
            afterJson: { assignmentId, attemptNumber: created.attemptNumber, isLate }
          },
          tx
        );

        await recordOutboxEvent(
          {
            aggregateType: "AssignmentSubmission",
            aggregateId: created.id,
            eventType: "ASSIGNMENT_PROCESSING",
            idempotencyKey: `submission:${created.id}`,
            payload: {
              submissionId: created.id,
              assignmentId,
              userId: req.user!.id,
              hasFile: Boolean(storedObject)
            }
          },
          tx
        );

        return created;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    );

    sendSuccess(res, submission, 201);
  })
);

router.get(
  "/submissions",
  requireAuth,
  requireRoles(RoleName.ASSESSOR, RoleName.INSTRUCTOR, RoleName.ADMIN),
  asyncHandler(async (req: Request, res: Response) => {
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const statusFilter = typeof req.query.status === "string" ? req.query.status : undefined;
    const isAdmin = req.user!.roles.includes(RoleName.ADMIN);
    const isInstructor = req.user!.roles.includes(RoleName.INSTRUCTOR);

    const where: Prisma.AssignmentSubmissionWhereInput = {
      ...(statusFilter ? { status: statusFilter as never } : {}),
      ...(!isAdmin
        ? {
            OR: [
              { assignedAssessorId: req.user!.id },
              ...(isInstructor
                ? [{ assignment: { course: { instructors: { some: { userId: req.user!.id } } } } }]
                : [])
            ]
          }
        : {})
    };

    const [total, submissions] = await Promise.all([
      prisma.assignmentSubmission.count({ where }),
      prisma.assignmentSubmission.findMany({
        where,
        skip,
        take: limit,
        orderBy: { submittedAt: "desc" },
        include: {
          learner: { select: { id: true, fullName: true, email: true } },
          assignment: {
            select: {
              id: true,
              title: true,
              maxScore: true,
              course: { select: { id: true, title: true } }
            }
          },
          files: { select: { id: true, fileName: true, mimeType: true, sizeBytes: true } },
          grades: true
        }
      })
    ]);

    sendSuccess(res, submissions, 200, {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit))
    });
  })
);

router.get(
  "/submissions/:id",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const submission = await prisma.assignmentSubmission.findUnique({
      where: { id: req.params.id! },
      include: {
        learner: { select: { id: true, fullName: true, email: true } },
        assignment: {
          include: {
            rubric: { include: { criteria: { orderBy: { sortOrder: "asc" } } } }
          }
        },
        files: true,
        rubricScores: true,
        grades: true,
        feedbackEntries: true
      }
    });
    if (!submission) throw new NotFoundError("SUBMISSION_NOT_FOUND", "Submission not found.");

    const isOwner = submission.userId === req.user!.id;
    const isAssignedAssessor = submission.assignedAssessorId === req.user!.id;
    const { isStaff } = await isCourseStaff(submission.assignment.courseId, req.user!);

    if (!isOwner && !isAssignedAssessor && !isStaff) {
      throw new ForbiddenError("FORBIDDEN", "Not authorized to access this submission.");
    }

    const filesWithSignedUrls = submission.files.map((f) => ({
      ...f,
      downloadUrl: createSignedFileUrl(f.storageKey, req.user!.id, 900)
    }));

    sendSuccess(res, {
      ...submission,
      files: filesWithSignedUrls
    });
  })
);

export const submissionsRouter = router;
