import { RoleName, UserStatus } from "@prisma/client";
import { Request, Response, Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../common/asyncHandler.js";
import { ForbiddenError, NotFoundError } from "../../common/errors.js";
import { parsePagination, sendSuccess } from "../../common/response.js";
import { prisma } from "../../database/prisma.js";
import { requireAuth, requireRoles } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { recordAuditLog } from "../audit/audit.service.js";

const router = Router();

const updateProfileSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  timezone: z.string().min(1).max(64).optional(),
  bio: z.string().max(1000).optional(),
  emailEnabled: z.boolean().optional(),
  inAppEnabled: z.boolean().optional(),
  calendarEnabled: z.boolean().optional()
});

const adminUpdateUserSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  status: z.nativeEnum(UserStatus).optional(),
  timezone: z.string().min(1).max(64).optional()
});

const updateRolesSchema = z.object({
  roles: z.array(z.nativeEnum(RoleName)).min(1)
});

function formatUser(user: {
  id: string;
  email: string;
  fullName: string;
  status: UserStatus;
  avatarUrl: string | null;
  timezone: string;
  bio: string | null;
  lastLoginAt: Date | null;
  createdAt: Date;
  userRoles?: Array<{ role: { name: RoleName } }>;
}) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    status: user.status,
    avatarUrl: user.avatarUrl,
    timezone: user.timezone,
    bio: user.bio,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
    roles: user.userRoles ? user.userRoles.map((ur) => ur.role.name) : []
  };
}

router.get(
  "/me",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      include: {
        userRoles: { include: { role: true } },
        notificationPreferences: true
      }
    });
    if (!user) throw new NotFoundError("USER_NOT_FOUND", "User not found.");
    sendSuccess(res, {
      ...formatUser(user),
      permissions: req.user!.permissions,
      notificationPreferences: user.notificationPreferences
    });
  })
);

router.patch(
  "/me",
  requireAuth,
  validateBody(updateProfileSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const { fullName, timezone, bio, emailEnabled, inAppEnabled, calendarEnabled } = req.body;
    const updated = await prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: req.user!.id },
        data: {
          ...(fullName !== undefined ? { fullName } : {}),
          ...(timezone !== undefined ? { timezone } : {}),
          ...(bio !== undefined ? { bio } : {})
        },
        include: { userRoles: { include: { role: true } } }
      });
      if (
        emailEnabled !== undefined ||
        inAppEnabled !== undefined ||
        calendarEnabled !== undefined
      ) {
        await tx.notificationPreference.upsert({
          where: { userId: req.user!.id },
          create: {
            userId: req.user!.id,
            emailEnabled: emailEnabled ?? true,
            inAppEnabled: inAppEnabled ?? true,
            calendarEnabled: calendarEnabled ?? true
          },
          update: {
            ...(emailEnabled !== undefined ? { emailEnabled } : {}),
            ...(inAppEnabled !== undefined ? { inAppEnabled } : {}),
            ...(calendarEnabled !== undefined ? { calendarEnabled } : {})
          }
        });
      }
      return user;
    });
    sendSuccess(res, formatUser(updated));
  })
);

router.get(
  "/",
  requireAuth,
  requireRoles(RoleName.ADMIN, RoleName.INSTRUCTOR),
  asyncHandler(async (req: Request, res: Response) => {
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const roleFilter = typeof req.query.role === "string" ? (req.query.role as RoleName) : undefined;

    const where = {
      ...(search
        ? {
            OR: [
              { fullName: { contains: search, mode: "insensitive" as const } },
              { email: { contains: search, mode: "insensitive" as const } }
            ]
          }
        : {}),
      ...(roleFilter && Object.values(RoleName).includes(roleFilter)
        ? { userRoles: { some: { role: { name: roleFilter } } } }
        : {})
    };

    const [total, users] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        include: { userRoles: { include: { role: true } } }
      })
    ]);

    sendSuccess(res, users.map(formatUser), 200, {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit))
    });
  })
);

router.get(
  "/:id",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const targetId = req.params.id!;
    const isAdmin = req.user!.roles.includes(RoleName.ADMIN);
    if (!isAdmin && targetId !== req.user!.id) {
      throw new ForbiddenError("FORBIDDEN", "You can only inspect your own user profile.");
    }
    const user = await prisma.user.findUnique({
      where: { id: targetId },
      include: { userRoles: { include: { role: true } } }
    });
    if (!user) throw new NotFoundError("USER_NOT_FOUND", "User not found.");
    sendSuccess(res, formatUser(user));
  })
);

router.patch(
  "/:id",
  requireAuth,
  requireRoles(RoleName.ADMIN),
  validateBody(adminUpdateUserSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const targetId = req.params.id!;
    const existing = await prisma.user.findUnique({ where: { id: targetId } });
    if (!existing) throw new NotFoundError("USER_NOT_FOUND", "User not found.");

    const updated = await prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: targetId },
        data: req.body,
        include: { userRoles: { include: { role: true } } }
      });
      await recordAuditLog(
        {
          actorId: req.user!.id,
          action: "USER_UPDATED",
          resourceType: "User",
          resourceId: targetId,
          requestId: res.locals.requestId,
          beforeJson: { status: existing.status, fullName: existing.fullName },
          afterJson: { status: user.status, fullName: user.fullName }
        },
        tx
      );
      return user;
    });

    sendSuccess(res, formatUser(updated));
  })
);

router.put(
  "/:id/roles",
  requireAuth,
  requireRoles(RoleName.ADMIN),
  validateBody(updateRolesSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const targetId = req.params.id!;
    const requestedRoles: RoleName[] = Array.from(new Set(req.body.roles));
    const user = await prisma.user.findUnique({ where: { id: targetId } });
    if (!user) throw new NotFoundError("USER_NOT_FOUND", "User not found.");

    const roleRecords = await prisma.role.findMany({
      where: { name: { in: requestedRoles } }
    });
    if (roleRecords.length !== requestedRoles.length) {
      throw new NotFoundError("ROLE_NOT_FOUND", "One or more specified roles do not exist.");
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.userRole.deleteMany({ where: { userId: targetId } });
      await tx.userRole.createMany({
        data: roleRecords.map((role) => ({
          userId: targetId,
          roleId: role.id,
          assignedBy: req.user!.id
        }))
      });
      await recordAuditLog(
        {
          actorId: req.user!.id,
          action: "USER_ROLES_UPDATED",
          resourceType: "User",
          resourceId: targetId,
          requestId: res.locals.requestId,
          afterJson: { roles: requestedRoles }
        },
        tx
      );
      return tx.user.findUniqueOrThrow({
        where: { id: targetId },
        include: { userRoles: { include: { role: true } } }
      });
    });

    sendSuccess(res, formatUser(updated));
  })
);

export const usersRouter = router;
