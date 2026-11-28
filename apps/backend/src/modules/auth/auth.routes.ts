import { Request, Response, Router } from "express";
import { asyncHandler } from "../../common/asyncHandler.js";
import { UnauthorizedError } from "../../common/errors.js";
import { sendSuccess } from "../../common/response.js";
import { env } from "../../config/env.js";
import { requireAuth } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import {
  forgotPasswordSchema,
  loginSchema,
  refreshSchema,
  registerSchema,
  resetPasswordSchema
} from "./auth.schema.js";
import {
  listUserSessions,
  loginUser,
  logoutSession,
  registerLearner,
  requestPasswordReset,
  resetPassword,
  rotateRefreshToken
} from "./auth.service.js";

const router = Router();

function setAuthCookies(
  res: Response,
  bundle: { accessToken: string; refreshToken: string; csrfToken: string }
): void {
  const baseCookie = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: env.COOKIE_SECURE,
    path: "/"
  };
  res.cookie("edusphere_access", bundle.accessToken, {
    ...baseCookie,
    maxAge: 15 * 60 * 1000
  });
  res.cookie("edusphere_refresh", bundle.refreshToken, {
    ...baseCookie,
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
  res.cookie("edusphere_csrf", bundle.csrfToken, {
    httpOnly: false,
    sameSite: "lax" as const,
    secure: env.COOKIE_SECURE,
    path: "/",
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
}

function clearAuthCookies(res: Response): void {
  res.clearCookie("edusphere_access", { path: "/" });
  res.clearCookie("edusphere_refresh", { path: "/" });
  res.clearCookie("edusphere_csrf", { path: "/" });
}

router.post(
  "/register",
  validateBody(registerSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const result = await registerLearner(req.body, {
      ipAddress: req.ip,
      userAgent: req.header("user-agent"),
      requestId: res.locals.requestId
    });
    setAuthCookies(res, result);
    sendSuccess(res, result, 201);
  })
);

router.post(
  "/login",
  validateBody(loginSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const result = await loginUser(req.body, {
      ipAddress: req.ip,
      userAgent: req.header("user-agent"),
      requestId: res.locals.requestId
    });
    setAuthCookies(res, result);
    sendSuccess(res, result);
  })
);

router.post(
  "/refresh",
  validateBody(refreshSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const token =
      (req.body.refreshToken as string | undefined) ??
      (req.cookies?.edusphere_refresh as string | undefined);
    if (!token) {
      throw new UnauthorizedError("MISSING_REFRESH_TOKEN", "Refresh token is required.");
    }
    const result = await rotateRefreshToken(token, {
      ipAddress: req.ip,
      requestId: res.locals.requestId
    });
    setAuthCookies(res, result);
    sendSuccess(res, result);
  })
);

router.post(
  "/logout",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    await logoutSession(req.user!.id, req.user!.sessionId, {
      ipAddress: req.ip,
      requestId: res.locals.requestId
    });
    clearAuthCookies(res);
    sendSuccess(res, { loggedOut: true });
  })
);

router.post(
  "/forgot-password",
  validateBody(forgotPasswordSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const result = await requestPasswordReset(req.body.email, {
      ipAddress: req.ip,
      requestId: res.locals.requestId
    });
    sendSuccess(res, result);
  })
);

router.post(
  "/reset-password",
  validateBody(resetPasswordSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const result = await resetPassword(req.body, {
      ipAddress: req.ip,
      requestId: res.locals.requestId
    });
    sendSuccess(res, result);
  })
);

router.get(
  "/sessions",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const sessions = await listUserSessions(req.user!.id);
    sendSuccess(res, sessions);
  })
);

export const authRouter = router;
