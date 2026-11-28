import { RoleName } from "@prisma/client";
import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { ForbiddenError, UnauthorizedError } from "../common/errors.js";
import { env } from "../config/env.js";
import { prisma } from "../database/prisma.js";

export interface AuthenticatedUser {
  id: string;
  email: string;
  fullName: string;
  roles: RoleName[];
  permissions: string[];
  sessionId: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      authSource?: "bearer" | "cookie";
    }
  }
}

interface AccessTokenPayload {
  sub: string;
  sessionId: string;
  roles: RoleName[];
}

function extractToken(req: Request): { token: string; source: "bearer" | "cookie" } | null {
  const authHeader = req.header("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) return { token, source: "bearer" };
  }
  const cookieToken = req.cookies?.edusphere_access as string | undefined;
  if (cookieToken) {
    return { token: cookieToken, source: "cookie" };
  }
  return null;
}

async function resolveUser(token: string): Promise<AuthenticatedUser> {
  let decoded: AccessTokenPayload;
  try {
    decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessTokenPayload;
  } catch {
    throw new UnauthorizedError("INVALID_TOKEN", "Invalid or expired access token.");
  }

  const session = await prisma.userSession.findUnique({
    where: { id: decoded.sessionId },
    include: {
      user: {
        include: {
          userRoles: {
            include: {
              role: {
                include: {
                  rolePermissions: {
                    include: { permission: true }
                  }
                }
              }
            }
          }
        }
      }
    }
  });

  if (!session || session.revokedAt || session.expiresAt < new Date()) {
    throw new UnauthorizedError("SESSION_REVOKED", "User session has expired or been revoked.");
  }

  if (session.user.status !== "ACTIVE") {
    throw new UnauthorizedError("ACCOUNT_INACTIVE", "User account is suspended or deactivated.");
  }

  const roles = session.user.userRoles.map((ur) => ur.role.name);
  const permissions = Array.from(
    new Set(
      session.user.userRoles.flatMap((ur) =>
        ur.role.rolePermissions.map((rp) => rp.permission.code)
      )
    )
  );

  return {
    id: session.user.id,
    email: session.user.email,
    fullName: session.user.fullName,
    roles,
    permissions,
    sessionId: session.id
  };
}

export async function authenticateOptional(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  const extracted = extractToken(req);
  if (!extracted) {
    next();
    return;
  }
  try {
    req.user = await resolveUser(extracted.token);
    req.authSource = extracted.source;
  } catch {
    // Optional auth leaves req.user unset on expired/invalid tokens
  }
  next();
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const extracted = extractToken(req);
    if (!extracted) {
      throw new UnauthorizedError("MISSING_TOKEN", "Authentication token is required.");
    }
    req.user = await resolveUser(extracted.token);
    req.authSource = extracted.source;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRoles(...allowedRoles: RoleName[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new UnauthorizedError());
      return;
    }
    const hasRole = req.user.roles.some((r) => allowedRoles.includes(r));
    if (!hasRole) {
      next(
        new ForbiddenError(
          "INSUFFICIENT_ROLE",
          `Requires one of roles: ${allowedRoles.join(", ")}`
        )
      );
      return;
    }
    next();
  };
}

export function requirePermissions(...requiredPermissions: string[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new UnauthorizedError());
      return;
    }
    if (req.user.roles.includes(RoleName.ADMIN)) {
      next();
      return;
    }
    const hasAll = requiredPermissions.every((p) => req.user?.permissions.includes(p));
    if (!hasAll) {
      next(
        new ForbiddenError(
          "INSUFFICIENT_PERMISSION",
          `Missing required permission(s): ${requiredPermissions.join(", ")}`
        )
      );
      return;
    }
    next();
  };
}

const CSRF_EXEMPT_PREFIXES = [
  "/api/v1/auth/login",
  "/api/v1/auth/register",
  "/api/v1/auth/refresh",
  "/api/v1/auth/forgot-password",
  "/api/v1/auth/reset-password",
  "/api/v1/integrations/payments/webhook"
];

export function csrfProtection(req: Request, _res: Response, next: NextFunction): void {
  const mutating = ["POST", "PUT", "PATCH", "DELETE"].includes(req.method.toUpperCase());
  if (!mutating) {
    next();
    return;
  }
  if (CSRF_EXEMPT_PREFIXES.some((prefix) => req.originalUrl.startsWith(prefix))) {
    next();
    return;
  }
  const hasBearer = Boolean(req.header("authorization")?.startsWith("Bearer "));
  const hasCookieAuth = Boolean(req.cookies?.edusphere_access);
  if (!hasBearer && (hasCookieAuth || req.authSource === "cookie")) {
    const cookieCsrf = req.cookies?.edusphere_csrf as string | undefined;
    const headerCsrf = req.header("x-csrf-token");
    if (!cookieCsrf || !headerCsrf || cookieCsrf !== headerCsrf) {
      next(new ForbiddenError("CSRF_INVALID", "Invalid or missing X-CSRF-Token."));
      return;
    }
  }
  next();
}
