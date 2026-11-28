import { EnrollmentStatus, Prisma, RoleName } from "@prisma/client";
import { Request, Response, Router } from "express";
import { asyncHandler } from "../../common/asyncHandler.js";
import { ConflictError, ForbiddenError, NotFoundError } from "../../common/errors.js";
import { sendSuccess } from "../../common/response.js";
import { prisma } from "../../database/prisma.js";
import { AuthenticatedUser, requireAuth } from "../../middleware/auth.js";
import { analyticsClient } from "../../utils/analyticsClient.js";
import { recordAuditLog, recordOutboxEvent } from "../audit/audit.service.js";
import { isCourseStaff } from "../courses/courses.service.js";

const router = Router();

export async function issueCourseCertificate(
  courseId: string,
  targetUserId: string,
  actor: AuthenticatedUser,
  requestId?: string
) {
  if (targetUserId !== actor.id && !actor.roles.includes(RoleName.ADMIN)) {
    throw new ForbiddenError("FORBIDDEN", "Only an administrator can issue a certificate for another user.");
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_courseId: { userId: targetUserId, courseId } },
    include: {
      user: true,
      course: {
        include: {
          topics: {
            include: {
              lessons: { where: { isRequired: true, isPublished: true }, select: { id: true } }
            }
          },
          assessments: { where: { isRequired: true }, include: { policy: true } },
          assignments: { where: { isRequired: true } }
        }
      },
      certificate: true
    }
  });

  if (!enrollment) {
    throw new NotFoundError("ENROLLMENT_NOT_FOUND", "Learner is not enrolled in this course.");
  }

  if (enrollment.certificate && !enrollment.certificate.revokedAt) {
    return enrollment.certificate;
  }

  const requiredLessonIds = enrollment.course.topics.flatMap((t) => t.lessons.map((l) => l.id));
  const completedLessons =
    requiredLessonIds.length > 0
      ? await prisma.lessonProgress.count({
          where: {
            enrollmentId: enrollment.id,
            lessonId: { in: requiredLessonIds },
            status: "COMPLETED"
          }
        })
      : 0;

  const assessmentScores: number[] = [];
  for (const assess of enrollment.course.assessments) {
    const bestAttempt = await prisma.assessmentAttempt.findFirst({
      where: {
        enrollmentId: enrollment.id,
        assessmentVersion: { assessmentId: assess.id },
        result: { isNot: null }
      },
      include: { result: true },
      orderBy: { result: { percentage: "desc" } }
    });
    if (!bestAttempt?.result) {
      throw new ConflictError(
        "CERTIFICATE_NOT_ELIGIBLE",
        `Required assessment '${assess.title}' has not been completed.`
      );
    }
    assessmentScores.push(bestAttempt.result.percentage);
  }

  const assignmentScores: number[] = [];
  for (const assign of enrollment.course.assignments) {
    const latestGrade = await prisma.grade.findFirst({
      where: {
        enrollmentId: enrollment.id,
        sourceType: "ASSIGNMENT",
        submission: { assignmentId: assign.id }
      },
      orderBy: { gradedAt: "desc" }
    });
    if (!latestGrade) {
      throw new ConflictError(
        "CERTIFICATE_NOT_ELIGIBLE",
        `Required assignment '${assign.title}' has not been graded yet.`
      );
    }
    assignmentScores.push(latestGrade.percentage);
  }

  const prep = await analyticsClient.prepareCertificate(
    {
      user_id: enrollment.userId,
      learner_name: enrollment.user.fullName,
      learner_email: enrollment.user.email,
      course_id: enrollment.courseId,
      course_title: enrollment.course.title,
      enrollment_id: enrollment.id,
      completed_required_lessons: completedLessons,
      total_required_lessons: requiredLessonIds.length,
      assessment_scores_pct: assessmentScores,
      assignment_scores_pct: assignmentScores,
      passing_score_pct: enrollment.course.passingScorePct,
      issued_year: new Date().getUTCFullYear()
    },
    requestId
  );

  if (!prep.eligible) {
    throw new ConflictError("CERTIFICATE_NOT_ELIGIBLE", prep.reasons.join(" "), {
      reasons: prep.reasons
    });
  }

  const template = await prisma.certificateTemplate.findFirst({
    where: { isDefault: true }
  });
  const templateId =
    template?.id ??
    (
      await prisma.certificateTemplate.create({
        data: {
          code: "EDUSPHERE_DEFAULT",
          name: "EduSphere Standard Certificate",
          isDefault: true,
          layoutJson: { theme: "academic-navy-gold" }
        }
      })
    ).id;

  return prisma.$transaction(async (tx) => {
    const cert = await tx.certificate.create({
      data: {
        userId: enrollment.userId,
        courseId: enrollment.courseId,
        enrollmentId: enrollment.id,
        templateId,
        verificationCode: prep.verification_code,
        finalScorePct: prep.final_score_pct,
        honorsTier: prep.honors_tier,
        payloadJson: prep.payload as Prisma.InputJsonValue
      }
    });

    await tx.enrollment.update({
      where: { id: enrollment.id },
      data: { status: EnrollmentStatus.COMPLETED, completedAt: new Date() }
    });

    await tx.courseProgress.updateMany({
      where: { enrollmentId: enrollment.id },
      data: { isEligibleForCertificate: true, progressPct: 100 }
    });

    await recordAuditLog(
      {
        actorId: actor.id,
        action: "CERTIFICATE_ISSUED",
        resourceType: "Certificate",
        resourceId: cert.id,
        requestId,
        afterJson: {
          verificationCode: cert.verificationCode,
          finalScorePct: cert.finalScorePct,
          honorsTier: cert.honorsTier
        }
      },
      tx
    );

    await recordOutboxEvent(
      {
        aggregateType: "Certificate",
        aggregateId: cert.id,
        eventType: "EMAIL_CERTIFICATE_ISSUED",
        idempotencyKey: `cert:${cert.id}`,
        payload: {
          userId: enrollment.userId,
          email: enrollment.user.email,
          fullName: enrollment.user.fullName,
          courseTitle: enrollment.course.title,
          verificationCode: cert.verificationCode
        }
      },
      tx
    );

    return cert;
  });
}

router.get(
  "/certificates/me",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const certificates = await prisma.certificate.findMany({
      where: { userId: req.user!.id, revokedAt: null },
      orderBy: { issuedAt: "desc" },
      include: {
        course: { select: { id: true, title: true, slug: true, level: true } },
        template: { select: { id: true, name: true, code: true } }
      }
    });
    sendSuccess(res, certificates);
  })
);

router.get(
  "/certificates/verify/:verificationCode",
  asyncHandler(async (req: Request, res: Response) => {
    const code = req.params.verificationCode!.trim().toUpperCase();
    const cert = await prisma.certificate.findUnique({
      where: { verificationCode: code },
      include: {
        user: { select: { fullName: true } },
        course: { select: { id: true, title: true, slug: true } }
      }
    });

    const status = !cert ? "INVALID" : cert.revokedAt ? "REVOKED" : "VALID";

    await prisma.certificateVerification.create({
      data: {
        certificateId: cert?.id ?? null,
        verificationCode: code,
        status,
        verifierIp: req.ip,
        userAgent: req.header("user-agent")
      }
    });

    if (!cert || cert.revokedAt) {
      throw new NotFoundError(
        cert?.revokedAt ? "CERTIFICATE_REVOKED" : "CERTIFICATE_INVALID",
        cert?.revokedAt ? "This certificate has been revoked." : "Certificate verification code not found."
      );
    }

    sendSuccess(res, {
      valid: true,
      verificationCode: cert.verificationCode,
      recipientName: cert.user.fullName,
      courseTitle: cert.course.title,
      finalScorePct: cert.finalScorePct,
      honorsTier: cert.honorsTier,
      issuedAt: cert.issuedAt
    });
  })
);

router.post(
  "/courses/:courseId/certificates/issue",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const requestedUserId =
      typeof req.body?.userId === "string" && req.user!.roles.includes(RoleName.ADMIN)
        ? req.body.userId
        : req.user!.id;

    const cert = await issueCourseCertificate(
      req.params.courseId!,
      requestedUserId,
      req.user!,
      res.locals.requestId
    );
    sendSuccess(res, cert, 201);
  })
);

router.get(
  "/certificates/:id",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const cert = await prisma.certificate.findUnique({
      where: { id: req.params.id! },
      include: {
        user: { select: { id: true, fullName: true, email: true } },
        course: { select: { id: true, title: true, slug: true } },
        template: true
      }
    });
    if (!cert) throw new NotFoundError("CERTIFICATE_NOT_FOUND", "Certificate not found.");

    const { isStaff } = await isCourseStaff(cert.courseId, req.user!);
    if (cert.userId !== req.user!.id && !isStaff) {
      throw new ForbiddenError("FORBIDDEN", "Cannot view another learner's certificate.");
    }

    sendSuccess(res, cert);
  })
);

export const certificatesRouter = router;
