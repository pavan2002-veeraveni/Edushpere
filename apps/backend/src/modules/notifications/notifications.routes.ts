import { Request, Response, Router } from "express";
import { asyncHandler } from "../../common/asyncHandler.js";
import { ForbiddenError, NotFoundError } from "../../common/errors.js";
import { sendSuccess } from "../../common/response.js";
import { prisma } from "../../database/prisma.js";
import { requireAuth } from "../../middleware/auth.js";

const router = Router();

router.get(
  "/me",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const notifications = await prisma.notification.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: "desc" },
      take: 50
    });
    const unreadCount = notifications.filter((n) => !n.readAt).length;
    sendSuccess(res, { notifications, unreadCount });
  })
);

router.patch(
  "/:id/read",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const notification = await prisma.notification.findUnique({
      where: { id: req.params.id! }
    });
    if (!notification) throw new NotFoundError("NOTIFICATION_NOT_FOUND", "Notification not found.");
    if (notification.userId !== req.user!.id) {
      throw new ForbiddenError("FORBIDDEN", "Cannot mark another user's notification as read.");
    }
    const updated = await prisma.notification.update({
      where: { id: notification.id },
      data: { readAt: notification.readAt ?? new Date() }
    });
    sendSuccess(res, updated);
  })
);

router.patch(
  "/read-all",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    await prisma.notification.updateMany({
      where: { userId: req.user!.id, readAt: null },
      data: { readAt: new Date() }
    });
    sendSuccess(res, { updated: true });
  })
);

export const notificationsRouter = router;
