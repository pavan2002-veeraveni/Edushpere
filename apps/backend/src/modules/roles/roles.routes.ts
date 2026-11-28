import { RoleName } from "@prisma/client";
import { Request, Response, Router } from "express";
import { asyncHandler } from "../../common/asyncHandler.js";
import { sendSuccess } from "../../common/response.js";
import { prisma } from "../../database/prisma.js";
import { requireAuth, requireRoles } from "../../middleware/auth.js";

const router = Router();

router.get(
  "/",
  requireAuth,
  requireRoles(RoleName.ADMIN),
  asyncHandler(async (_req: Request, res: Response) => {
    const roles = await prisma.role.findMany({
      orderBy: { name: "asc" },
      include: {
        rolePermissions: {
          include: { permission: true }
        },
        _count: { select: { userRoles: true } }
      }
    });

    sendSuccess(
      res,
      roles.map((r) => ({
        id: r.id,
        name: r.name,
        description: r.description,
        userCount: r._count.userRoles,
        permissions: r.rolePermissions.map((rp) => rp.permission)
      }))
    );
  })
);

export const rolesRouter = router;
