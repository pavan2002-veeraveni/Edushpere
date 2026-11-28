import { CourseStatus, Prisma, RoleName } from "@prisma/client";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../common/errors.js";
import { prisma } from "../../database/prisma.js";
import { AuthenticatedUser } from "../../middleware/auth.js";
import { recordAuditLog } from "../audit/audit.service.js";

export async function isCourseStaff(courseId: string, user: AuthenticatedUser): Promise<{
  isStaff: boolean;
  canPublish: boolean;
}> {
  if (user.roles.includes(RoleName.ADMIN)) {
    return { isStaff: true, canPublish: true };
  }
  const course = await prisma.course.findFirst({
    where: { id: courseId, deletedAt: null },
    include: {
      authors: { where: { userId: user.id } },
      instructors: { where: { userId: user.id } }
    }
  });
  if (!course) {
    throw new NotFoundError("COURSE_NOT_FOUND", "Course not found.");
  }
  const authorEntry = course.authors[0];
  const instructorEntry = course.instructors[0];
  const isCreator = course.createdById === user.id;
  const isStaff = Boolean(authorEntry || instructorEntry || isCreator);
  const canPublish = Boolean(isCreator || authorEntry?.canPublish || instructorEntry);
  return { isStaff, canPublish };
}

export async function assertCanManageCourse(
  courseId: string,
  user: AuthenticatedUser,
  requirePublish = false
): Promise<void> {
  const { isStaff, canPublish } = await isCourseStaff(courseId, user);
  if (!isStaff) {
    throw new ForbiddenError("COURSE_ACCESS_DENIED", "You do not have authoring/instructor access to this course.");
  }
  if (requirePublish && !canPublish) {
    throw new ForbiddenError("COURSE_PUBLISH_DENIED", "You do not have permission to publish this course.");
  }
}

export async function buildCourseSnapshot(courseId: string, tx?: Prisma.TransactionClient) {
  const db = tx ?? prisma;
  return db.course.findUniqueOrThrow({
    where: { id: courseId },
    include: {
      category: true,
      prerequisites: {
        include: {
          prerequisiteCourse: { select: { id: true, title: true, slug: true } }
        }
      },
      topics: {
        orderBy: { sortOrder: "asc" },
        include: {
          lessons: {
            orderBy: { sortOrder: "asc" },
            include: {
              resources: true,
              attachments: {
                select: { id: true, fileName: true, mimeType: true, sizeBytes: true }
              }
            }
          }
        }
      },
      assessments: {
        select: { id: true, title: true, assessmentType: true, isRequired: true, activeVersionId: true }
      },
      assignments: {
        select: { id: true, title: true, maxScore: true, passingScore: true, isRequired: true, dueAt: true }
      }
    }
  });
}

export async function createCourse(
  input: {
    slug: string;
    title: string;
    subtitle?: string;
    description: string;
    categoryId?: string;
    level?: "BEGINNER" | "INTERMEDIATE" | "ADVANCED";
    priceCents?: number;
    currency?: string;
    requireSequential?: boolean;
    passingScorePct?: number;
    estimatedHours?: number;
  },
  user: AuthenticatedUser,
  requestId?: string
) {
  return prisma.$transaction(async (tx) => {
    const course = await tx.course.create({
      data: {
        slug: input.slug,
        title: input.title,
        subtitle: input.subtitle,
        description: input.description,
        categoryId: input.categoryId,
        createdById: user.id,
        level: input.level ?? "BEGINNER",
        priceCents: input.priceCents ?? 0,
        currency: input.currency ?? "USD",
        requireSequential: input.requireSequential ?? true,
        passingScorePct: input.passingScorePct ?? 70,
        estimatedHours: input.estimatedHours ?? 4,
        status: CourseStatus.DRAFT
      }
    });

    await tx.courseAuthor.create({
      data: { courseId: course.id, userId: user.id, canPublish: true }
    });
    await tx.courseInstructor.create({
      data: { courseId: course.id, userId: user.id, isPrimary: true }
    });

    const snapshot = await buildCourseSnapshot(course.id, tx);
    await tx.courseVersion.create({
      data: {
        courseId: course.id,
        versionNumber: 1,
        status: "DRAFT",
        changelog: "Initial course draft created",
        snapshotJson: snapshot as unknown as Prisma.InputJsonValue,
        createdById: user.id
      }
    });

    await tx.courseChangeHistory.create({
      data: {
        courseId: course.id,
        versionNumber: 1,
        actorId: user.id,
        changeType: "COURSE_CREATED",
        summary: `Created course '${course.title}'`
      }
    });

    await recordAuditLog(
      {
        actorId: user.id,
        action: "COURSE_CREATED",
        resourceType: "Course",
        resourceId: course.id,
        requestId,
        afterJson: { title: course.title, slug: course.slug }
      },
      tx
    );

    return course;
  });
}

export async function createNewCourseVersion(
  courseId: string,
  changelog: string,
  user: AuthenticatedUser
) {
  await assertCanManageCourse(courseId, user);

  return prisma.$transaction(async (tx) => {
    const latest = await tx.courseVersion.findFirst({
      where: { courseId },
      orderBy: { versionNumber: "desc" }
    });
    const nextVersionNumber = (latest?.versionNumber ?? 0) + 1;
    const snapshot = await buildCourseSnapshot(courseId, tx);

    const version = await tx.courseVersion.create({
      data: {
        courseId,
        versionNumber: nextVersionNumber,
        status: "DRAFT",
        changelog,
        snapshotJson: snapshot as unknown as Prisma.InputJsonValue,
        createdById: user.id
      }
    });

    await tx.courseChangeHistory.create({
      data: {
        courseId,
        versionNumber: nextVersionNumber,
        actorId: user.id,
        changeType: "VERSION_SNAPSHOTTED",
        summary: changelog
      }
    });

    return version;
  });
}

export async function publishCourse(
  courseId: string,
  changelog: string | undefined,
  user: AuthenticatedUser,
  requestId?: string
) {
  await assertCanManageCourse(courseId, user, true);

  return prisma.$transaction(async (tx) => {
    const course = await tx.course.findFirst({
      where: { id: courseId, deletedAt: null },
      include: {
        topics: {
          include: { lessons: true }
        }
      }
    });
    if (!course) throw new NotFoundError("COURSE_NOT_FOUND", "Course not found.");

    const lessonCount = course.topics.reduce((acc, t) => acc + t.lessons.length, 0);
    if (course.topics.length === 0 || lessonCount === 0) {
      throw new BadRequestError(
        "COURSE_INCOMPLETE",
        "A course must contain at least one topic and one lesson before publishing."
      );
    }

    const latest = await tx.courseVersion.findFirst({
      where: { courseId },
      orderBy: { versionNumber: "desc" }
    });
    const nextNum = (latest?.versionNumber ?? 0) + 1;
    const snapshot = await buildCourseSnapshot(courseId, tx);

    await tx.courseVersion.updateMany({
      where: { courseId, status: "PUBLISHED" },
      data: { status: "SUPERSEDED" }
    });

    const publishedVersion = await tx.courseVersion.create({
      data: {
        courseId,
        versionNumber: nextNum,
        status: "PUBLISHED",
        changelog: changelog ?? `Published version v${nextNum}`,
        snapshotJson: snapshot as unknown as Prisma.InputJsonValue,
        createdById: user.id,
        publishedAt: new Date()
      }
    });

    const updated = await tx.course.update({
      where: { id: courseId },
      data: {
        status: CourseStatus.PUBLISHED,
        publishedVersionId: publishedVersion.id,
        publishedAt: new Date()
      }
    });

    await tx.courseChangeHistory.create({
      data: {
        courseId,
        versionNumber: nextNum,
        actorId: user.id,
        changeType: "COURSE_PUBLISHED",
        summary: `Published version v${nextNum}`
      }
    });

    await recordAuditLog(
      {
        actorId: user.id,
        action: "COURSE_PUBLISHED",
        resourceType: "Course",
        resourceId: courseId,
        requestId,
        afterJson: { versionNumber: nextNum, publishedVersionId: publishedVersion.id }
      },
      tx
    );

    return { course: updated, publishedVersion };
  });
}
