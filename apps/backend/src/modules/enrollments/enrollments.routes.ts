import { Request, Response, Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../common/asyncHandler.js";
import { parsePagination, sendSuccess } from "../../common/response.js";
import { prisma } from "../../database/prisma.js";
import { requireAuth } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { assertCanManageCourse } from "../courses/courses.service.js";
import { enrollLearnerInCourse } from "./enrollments.service.js";

const router = Router();

const enrollSchema = z.object({
  cohortCode: z.string().min(2).max(64).optional(),
  paymentRef: z.string().min(4).max(120).optional()
});

router.post(
  "/courses/:courseId/enroll",
  requireAuth,
  validateBody(enrollSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const result = await enrollLearnerInCourse(
      {
        userId: req.user!.id,
        courseId: req.params.courseId!,
        cohortCode: req.body.cohortCode,
        paymentRef: req.body.paymentRef
      },
      res.locals.requestId
    );
    sendSuccess(res, result, 201);
  })
);

router.get(
  "/enrollments/me",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const enrollments = await prisma.enrollment.findMany({
      where: { userId: req.user!.id },
      orderBy: { enrolledAt: "desc" },
      include: {
        course: {
          select: {
            id: true,
            slug: true,
            title: true,
            subtitle: true,
            level: true,
            estimatedHours: true,
            passingScorePct: true,
            requireSequential: true
          }
        },
        courseProgress: true,
        certificate: {
          select: { id: true, verificationCode: true, issuedAt: true, honorsTier: true }
        }
      }
    });
    sendSuccess(res, enrollments);
  })
);

router.get(
  "/courses/:courseId/enrollments",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const courseId = req.params.courseId!;
    await assertCanManageCourse(courseId, req.user!);
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);

    const [total, enrollments] = await Promise.all([
      prisma.enrollment.count({ where: { courseId } }),
      prisma.enrollment.findMany({
        where: { courseId },
        skip,
        take: limit,
        orderBy: { enrolledAt: "desc" },
        include: {
          user: { select: { id: true, email: true, fullName: true } },
          courseProgress: true,
          certificate: { select: { id: true, verificationCode: true } }
        }
      })
    ]);

    sendSuccess(res, enrollments, 200, {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit))
    });
  })
);

export const enrollmentsRouter = router;
