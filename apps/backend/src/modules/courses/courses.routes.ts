import { CourseLevel, CourseStatus, Prisma, ReviewDecision, RoleName } from "@prisma/client";
import { Request, Response, Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../common/asyncHandler.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../common/errors.js";
import { parsePagination, sendSuccess } from "../../common/response.js";
import { prisma } from "../../database/prisma.js";
import { authenticateOptional, requireAuth, requireRoles } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { recordAuditLog } from "../audit/audit.service.js";
import {
  assertCanManageCourse,
  createCourse,
  createNewCourseVersion,
  isCourseStaff,
  publishCourse
} from "./courses.service.js";

const router = Router();

const createCourseSchema = z.object({
  slug: z.string().min(3).max(120).regex(/^[a-z0-9-]+$/),
  title: z.string().min(3).max(200),
  subtitle: z.string().max(300).optional(),
  description: z.string().min(10).max(5000),
  categoryId: z.string().uuid().optional(),
  level: z.nativeEnum(CourseLevel).optional(),
  priceCents: z.number().int().min(0).optional(),
  currency: z.string().length(3).optional(),
  requireSequential: z.boolean().optional(),
  passingScorePct: z.number().min(1).max(100).optional(),
  estimatedHours: z.number().positive().max(1000).optional()
});

const updateCourseSchema = createCourseSchema.partial();

const prerequisiteSchema = z.object({
  prerequisiteCourseId: z.string().uuid(),
  minScorePct: z.number().min(0).max(100).optional()
});

const versionSchema = z.object({
  changelog: z.string().min(3).max(500)
});

const reviewSchema = z.object({
  courseVersionId: z.string().uuid().optional(),
  decision: z.nativeEnum(ReviewDecision),
  notes: z.string().max(1000).optional()
});

const publishSchema = z.object({
  changelog: z.string().max(500).optional()
});

const assignStaffSchema = z.object({
  userId: z.string().uuid(),
  role: z.enum(["AUTHOR", "INSTRUCTOR"]),
  canPublish: z.boolean().optional(),
  isPrimary: z.boolean().optional()
});

router.get(
  "/categories",
  asyncHandler(async (_req: Request, res: Response) => {
    const categories = await prisma.courseCategory.findMany({ orderBy: { name: "asc" } });
    sendSuccess(res, categories);
  })
);

router.get(
  "/",
  authenticateOptional,
  asyncHandler(async (req: Request, res: Response) => {
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const level = typeof req.query.level === "string" ? (req.query.level as CourseLevel) : undefined;
    const categorySlug = typeof req.query.category === "string" ? req.query.category : undefined;
    const mine = req.query.mine === "true";

    const isAdmin = req.user?.roles.includes(RoleName.ADMIN) ?? false;
    const isStaffRole =
      req.user?.roles.some((r) => r === RoleName.COURSE_AUTHOR || r === RoleName.INSTRUCTOR) ?? false;

    const where: Prisma.CourseWhereInput = {
      deletedAt: null,
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: "insensitive" } },
              { description: { contains: search, mode: "insensitive" } }
            ]
          }
        : {}),
      ...(level && Object.values(CourseLevel).includes(level) ? { level } : {}),
      ...(categorySlug ? { category: { slug: categorySlug } } : {})
    };

    if (mine && req.user) {
      if (!isAdmin) {
        where.OR = [
          { createdById: req.user.id },
          { authors: { some: { userId: req.user.id } } },
          { instructors: { some: { userId: req.user.id } } }
        ];
      }
    } else if (!isAdmin) {
      if (isStaffRole && req.user) {
        where.AND = [
          {
            OR: [
              { status: CourseStatus.PUBLISHED },
              { createdById: req.user.id },
              { authors: { some: { userId: req.user.id } } },
              { instructors: { some: { userId: req.user.id } } }
            ]
          }
        ];
      } else {
        where.status = CourseStatus.PUBLISHED;
      }
    }

    const [total, courses] = await Promise.all([
      prisma.course.count({ where }),
      prisma.course.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        include: {
          category: { select: { id: true, slug: true, name: true } },
          instructors: {
            include: { user: { select: { id: true, fullName: true } } }
          },
          _count: {
            select: { topics: true, enrollments: true }
          }
        }
      })
    ]);

    sendSuccess(res, courses, 200, {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit))
    });
  })
);

router.post(
  "/",
  requireAuth,
  requireRoles(RoleName.COURSE_AUTHOR, RoleName.INSTRUCTOR, RoleName.ADMIN),
  validateBody(createCourseSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const course = await createCourse(req.body, req.user!, res.locals.requestId);
    sendSuccess(res, course, 201);
  })
);

router.get(
  "/:id",
  authenticateOptional,
  asyncHandler(async (req: Request, res: Response) => {
    const courseId = req.params.id!;
    const course = await prisma.course.findFirst({
      where: {
        deletedAt: null,
        OR: [{ id: courseId.match(/^[0-9a-f-]{36}$/i) ? courseId : undefined }, { slug: courseId }].filter(
          (v) => v.id !== undefined || v.slug !== undefined
        )
      },
      include: {
        category: true,
        prerequisites: {
          include: {
            prerequisiteCourse: { select: { id: true, title: true, slug: true } }
          }
        },
        instructors: {
          include: { user: { select: { id: true, fullName: true, email: true } } }
        },
        authors: {
          include: { user: { select: { id: true, fullName: true } } }
        },
        topics: {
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
        },
        assessments: {
          select: {
            id: true,
            title: true,
            description: true,
            assessmentType: true,
            isRequired: true,
            policy: true
          }
        },
        assignments: {
          select: {
            id: true,
            title: true,
            dueAt: true,
            maxScore: true,
            passingScore: true,
            isRequired: true
          }
        }
      }
    });

    if (!course) {
      throw new NotFoundError("COURSE_NOT_FOUND", "Course not found.");
    }

    let staffFlag = false;
    if (req.user) {
      staffFlag = (await isCourseStaff(course.id, req.user)).isStaff;
    }

    if (course.status !== CourseStatus.PUBLISHED && !staffFlag) {
      throw new ForbiddenError("COURSE_NOT_PUBLISHED", "This course is not publicly available yet.");
    }

    let enrollment = null;
    if (req.user) {
      enrollment = await prisma.enrollment.findUnique({
        where: { userId_courseId: { userId: req.user.id, courseId: course.id } },
        include: { courseProgress: true, lessonProgress: true }
      });
    }

    sendSuccess(res, { ...course, viewerEnrollment: enrollment, isStaff: staffFlag });
  })
);

router.patch(
  "/:id",
  requireAuth,
  validateBody(updateCourseSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const courseId = req.params.id!;
    await assertCanManageCourse(courseId, req.user!);

    const updated = await prisma.$transaction(async (tx) => {
      const course = await tx.course.update({
        where: { id: courseId },
        data: req.body
      });
      const latest = await tx.courseVersion.findFirst({
        where: { courseId },
        orderBy: { versionNumber: "desc" }
      });
      await tx.courseChangeHistory.create({
        data: {
          courseId,
          versionNumber: latest?.versionNumber ?? 1,
          actorId: req.user!.id,
          changeType: "COURSE_UPDATED",
          summary: `Updated course fields: ${Object.keys(req.body).join(", ")}`,
          diffJson: req.body as Prisma.InputJsonValue
        }
      });
      return course;
    });

    sendSuccess(res, updated);
  })
);

router.delete(
  "/:id",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const courseId = req.params.id!;
    await assertCanManageCourse(courseId, req.user!, true);

    await prisma.$transaction(async (tx) => {
      await tx.course.update({
        where: { id: courseId },
        data: { deletedAt: new Date(), status: CourseStatus.ARCHIVED }
      });
      await recordAuditLog(
        {
          actorId: req.user!.id,
          action: "COURSE_SOFT_DELETED",
          resourceType: "Course",
          resourceId: courseId,
          requestId: res.locals.requestId
        },
        tx
      );
    });

    sendSuccess(res, { deleted: true });
  })
);

router.post(
  "/:id/prerequisites",
  requireAuth,
  validateBody(prerequisiteSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const courseId = req.params.id!;
    await assertCanManageCourse(courseId, req.user!);
    if (req.body.prerequisiteCourseId === courseId) {
      throw new BadRequestError("SELF_PREREQUISITE", "A course cannot require itself as a prerequisite.");
    }
    const prereq = await prisma.coursePrerequisite.upsert({
      where: {
        courseId_prerequisiteCourseId: {
          courseId,
          prerequisiteCourseId: req.body.prerequisiteCourseId
        }
      },
      create: {
        courseId,
        prerequisiteCourseId: req.body.prerequisiteCourseId,
        minScorePct: req.body.minScorePct ?? null
      },
      update: {
        minScorePct: req.body.minScorePct ?? null
      }
    });
    sendSuccess(res, prereq, 201);
  })
);

router.post(
  "/:id/staff",
  requireAuth,
  requireRoles(RoleName.ADMIN, RoleName.INSTRUCTOR),
  validateBody(assignStaffSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const courseId = req.params.id!;
    await assertCanManageCourse(courseId, req.user!);
    if (req.body.role === "AUTHOR") {
      const entry = await prisma.courseAuthor.upsert({
        where: { courseId_userId: { courseId, userId: req.body.userId } },
        create: { courseId, userId: req.body.userId, canPublish: req.body.canPublish ?? false },
        update: { canPublish: req.body.canPublish ?? false }
      });
      sendSuccess(res, entry, 201);
      return;
    }
    const entry = await prisma.courseInstructor.upsert({
      where: { courseId_userId: { courseId, userId: req.body.userId } },
      create: { courseId, userId: req.body.userId, isPrimary: req.body.isPrimary ?? false },
      update: { isPrimary: req.body.isPrimary ?? false }
    });
    sendSuccess(res, entry, 201);
  })
);

router.post(
  "/:id/versions",
  requireAuth,
  validateBody(versionSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const version = await createNewCourseVersion(req.params.id!, req.body.changelog, req.user!);
    sendSuccess(res, version, 201);
  })
);

router.post(
  "/:id/review",
  requireAuth,
  requireRoles(RoleName.ADMIN, RoleName.INSTRUCTOR),
  validateBody(reviewSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const courseId = req.params.id!;
    const version = req.body.courseVersionId
      ? await prisma.courseVersion.findFirst({ where: { id: req.body.courseVersionId, courseId } })
      : await prisma.courseVersion.findFirst({
          where: { courseId },
          orderBy: { versionNumber: "desc" }
        });
    if (!version) throw new NotFoundError("VERSION_NOT_FOUND", "Course version not found.");

    const review = await prisma.$transaction(async (tx) => {
      const rec = await tx.contentReviewRecord.create({
        data: {
          courseId,
          courseVersionId: version.id,
          reviewerId: req.user!.id,
          decision: req.body.decision,
          notes: req.body.notes
        }
      });
      await tx.courseVersion.update({
        where: { id: version.id },
        data: { status: req.body.decision === "APPROVED" ? "IN_REVIEW" : "DRAFT" }
      });
      await tx.courseChangeHistory.create({
        data: {
          courseId,
          versionNumber: version.versionNumber,
          actorId: req.user!.id,
          changeType: `REVIEW_${req.body.decision}`,
          summary: req.body.notes ?? `Editorial review: ${req.body.decision}`
        }
      });
      return rec;
    });
    sendSuccess(res, review, 201);
  })
);

router.post(
  "/:id/publish",
  requireAuth,
  validateBody(publishSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const result = await publishCourse(
      req.params.id!,
      req.body.changelog,
      req.user!,
      res.locals.requestId
    );
    sendSuccess(res, result);
  })
);

router.get(
  "/:id/history",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const courseId = req.params.id!;
    await assertCanManageCourse(courseId, req.user!);
    const [versions, changes, reviews] = await Promise.all([
      prisma.courseVersion.findMany({
        where: { courseId },
        orderBy: { versionNumber: "desc" },
        select: {
          id: true,
          versionNumber: true,
          status: true,
          changelog: true,
          publishedAt: true,
          createdAt: true,
          createdBy: { select: { id: true, fullName: true } }
        }
      }),
      prisma.courseChangeHistory.findMany({
        where: { courseId },
        orderBy: { createdAt: "desc" },
        take: 50,
        include: { actor: { select: { id: true, fullName: true } } }
      }),
      prisma.contentReviewRecord.findMany({
        where: { courseId },
        orderBy: { createdAt: "desc" },
        include: { reviewer: { select: { id: true, fullName: true } } }
      })
    ]);
    sendSuccess(res, { versions, changes, reviews });
  })
);

export const coursesRouter = router;
