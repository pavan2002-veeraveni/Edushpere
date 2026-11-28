import { RoleName } from "@prisma/client";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import jwt, { SignOptions } from "jsonwebtoken";
import { v4 as uuidv4 } from "uuid";
import { BadRequestError, ConflictError, UnauthorizedError } from "../../common/errors.js";
import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { sha256Hex } from "../../utils/crypto.js";
import { recordAuditLog, recordOutboxEvent } from "../audit/audit.service.js";

interface TokenBundle {
  accessToken: string;
  refreshToken: string;
  csrfToken: string;
  sessionId: string;
}

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

function signTokens(
  userId: string,
  sessionId: string,
  roles: RoleName[],
  familyId: string
): TokenBundle {
  const accessToken = jwt.sign(
    { sub: userId, sessionId, roles },
    env.JWT_ACCESS_SECRET,
    { expiresIn: env.JWT_ACCESS_EXPIRES_IN } as SignOptions
  );

  const refreshToken = jwt.sign(
    { sub: userId, sessionId, familyId, jti: uuidv4() },
    env.JWT_REFRESH_SECRET,
    { expiresIn: env.JWT_REFRESH_EXPIRES_IN } as SignOptions
  );

  const csrfToken = crypto.randomBytes(24).toString("hex");
  return { accessToken, refreshToken, csrfToken, sessionId };
}

export async function registerLearner(
  input: { email: string; password: string; fullName: string; timezone?: string },
  meta: { ipAddress?: string; userAgent?: string; requestId?: string }
) {
  const normalizedEmail = input.email.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (existing) {
    throw new ConflictError("EMAIL_EXISTS", "An account with this email already exists.");
  }

  const learnerRole = await prisma.role.upsert({
    where: { name: RoleName.LEARNER },
    create: { name: RoleName.LEARNER, description: "Learner portal role" },
    update: {}
  });

  const passwordHash = await bcrypt.hash(input.password, env.BCRYPT_ROUNDS);
  const familyId = uuidv4();

  const result = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email: normalizedEmail,
        passwordHash,
        fullName: input.fullName.trim(),
        timezone: input.timezone ?? "UTC",
        lastLoginAt: new Date()
      }
    });

    await tx.userRole.create({
      data: {
        userId: user.id,
        roleId: learnerRole.id
      }
    });

    await tx.notificationPreference.create({
      data: { userId: user.id }
    });

    const session = await tx.userSession.create({
      data: {
        userId: user.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        expiresAt: new Date(Date.now() + SEVEN_DAYS_MS)
      }
    });

    const tokens = signTokens(user.id, session.id, [RoleName.LEARNER], familyId);

    await tx.refreshToken.create({
      data: {
        userId: user.id,
        sessionId: session.id,
        familyId,
        tokenHash: sha256Hex(tokens.refreshToken),
        expiresAt: new Date(Date.now() + SEVEN_DAYS_MS)
      }
    });

    await recordAuditLog(
      {
        actorId: user.id,
        action: "USER_REGISTERED",
        resourceType: "User",
        resourceId: user.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        afterJson: { email: user.email, roles: [RoleName.LEARNER] }
      },
      tx
    );

    await recordOutboxEvent(
      {
        aggregateType: "User",
        aggregateId: user.id,
        eventType: "EMAIL_WELCOME",
        idempotencyKey: `welcome:${user.id}`,
        payload: { userId: user.id, email: user.email, fullName: user.fullName }
      },
      tx
    );

    return { user, tokens };
  });

  return {
    user: {
      id: result.user.id,
      email: result.user.email,
      fullName: result.user.fullName,
      roles: [RoleName.LEARNER]
    },
    ...result.tokens
  };
}

export async function loginUser(
  input: { email: string; password: string },
  meta: { ipAddress?: string; userAgent?: string; requestId?: string }
) {
  const normalizedEmail = input.email.trim().toLowerCase();
  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    include: {
      userRoles: { include: { role: true } }
    }
  });

  if (!user) {
    throw new UnauthorizedError("INVALID_CREDENTIALS", "Invalid email or password.");
  }

  if (user.status !== "ACTIVE") {
    throw new UnauthorizedError("ACCOUNT_INACTIVE", "Account is suspended or deactivated.");
  }

  const passwordValid = await bcrypt.compare(input.password, user.passwordHash);
  if (!passwordValid) {
    await recordAuditLog({
      actorId: user.id,
      action: "LOGIN_FAILED",
      resourceType: "User",
      resourceId: user.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress
    });
    throw new UnauthorizedError("INVALID_CREDENTIALS", "Invalid email or password.");
  }

  const roles = user.userRoles.map((ur) => ur.role.name);
  const familyId = uuidv4();

  const tokens = await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() }
    });

    const session = await tx.userSession.create({
      data: {
        userId: user.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        expiresAt: new Date(Date.now() + SEVEN_DAYS_MS)
      }
    });

    const bundle = signTokens(user.id, session.id, roles, familyId);
    await tx.refreshToken.create({
      data: {
        userId: user.id,
        sessionId: session.id,
        familyId,
        tokenHash: sha256Hex(bundle.refreshToken),
        expiresAt: new Date(Date.now() + SEVEN_DAYS_MS)
      }
    });

    await recordAuditLog(
      {
        actorId: user.id,
        action: "USER_LOGIN",
        resourceType: "UserSession",
        resourceId: session.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress
      },
      tx
    );

    return bundle;
  });

  return {
    user: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      roles
    },
    ...tokens
  };
}

export async function rotateRefreshToken(
  rawRefreshToken: string,
  meta: { ipAddress?: string; requestId?: string }
) {
  let decoded: { sub: string; sessionId: string; familyId: string };
  try {
    decoded = jwt.verify(rawRefreshToken, env.JWT_REFRESH_SECRET) as {
      sub: string;
      sessionId: string;
      familyId: string;
    };
  } catch {
    throw new UnauthorizedError("INVALID_REFRESH_TOKEN", "Invalid or expired refresh token.");
  }

  const tokenHash = sha256Hex(rawRefreshToken);
  const stored = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: {
      session: true,
      user: {
        include: { userRoles: { include: { role: true } } }
      }
    }
  });

  if (!stored) {
    throw new UnauthorizedError("REFRESH_TOKEN_NOT_FOUND", "Refresh token not recognized.");
  }

  // Replay detection: token was already rotated or revoked
  if (stored.revokedAt || stored.replacedById) {
    await prisma.$transaction(async (tx) => {
      await tx.refreshToken.updateMany({
        where: { familyId: stored.familyId, revokedAt: null },
        data: { revokedAt: new Date() }
      });
      await tx.userSession.update({
        where: { id: stored.sessionId },
        data: { revokedAt: new Date() }
      });
      await recordAuditLog(
        {
          actorId: stored.userId,
          action: "REFRESH_TOKEN_REUSE_DETECTED",
          resourceType: "UserSession",
          resourceId: stored.sessionId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          afterJson: { familyId: stored.familyId }
        },
        tx
      );
    });
    throw new UnauthorizedError(
      "REFRESH_TOKEN_REUSE_DETECTED",
      "Refresh token reuse detected. Session family has been revoked."
    );
  }

  if (stored.expiresAt < new Date() || stored.session.revokedAt) {
    throw new UnauthorizedError("SESSION_EXPIRED", "Session has expired or been revoked.");
  }

  if (stored.user.status !== "ACTIVE") {
    throw new UnauthorizedError("ACCOUNT_INACTIVE", "User account is inactive.");
  }

  const roles = stored.user.userRoles.map((ur) => ur.role.name);
  const newBundle = signTokens(stored.userId, stored.sessionId, roles, decoded.familyId);
  const newHash = sha256Hex(newBundle.refreshToken);

  await prisma.$transaction(async (tx) => {
    const replacement = await tx.refreshToken.create({
      data: {
        userId: stored.userId,
        sessionId: stored.sessionId,
        familyId: stored.familyId,
        tokenHash: newHash,
        expiresAt: new Date(Date.now() + SEVEN_DAYS_MS)
      }
    });

    await tx.refreshToken.update({
      where: { id: stored.id },
      data: {
        revokedAt: new Date(),
        replacedById: replacement.id
      }
    });
  });

  return {
    user: {
      id: stored.user.id,
      email: stored.user.email,
      fullName: stored.user.fullName,
      roles
    },
    ...newBundle
  };
}

export async function logoutSession(
  userId: string,
  sessionId: string,
  meta: { ipAddress?: string; requestId?: string }
) {
  await prisma.$transaction(async (tx) => {
    await tx.userSession.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() }
    });
    await tx.refreshToken.updateMany({
      where: { sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() }
    });
    await recordAuditLog(
      {
        actorId: userId,
        action: "USER_LOGOUT",
        resourceType: "UserSession",
        resourceId: sessionId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress
      },
      tx
    );
  });
}

export async function requestPasswordReset(
  email: string,
  meta: { requestId?: string; ipAddress?: string }
) {
  const user = await prisma.user.findUnique({
    where: { email: email.trim().toLowerCase() }
  });

  if (!user) {
    return { message: "If the account exists, a password reset email has been queued." };
  }

  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = sha256Hex(rawToken);

  await prisma.$transaction(async (tx) => {
    await tx.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000)
      }
    });

    await recordOutboxEvent(
      {
        aggregateType: "User",
        aggregateId: user.id,
        eventType: "EMAIL_PASSWORD_RESET",
        idempotencyKey: `pwreset:${tokenHash}`,
        payload: {
          userId: user.id,
          email: user.email,
          fullName: user.fullName,
          resetTokenPreview: env.NODE_ENV === "test" ? rawToken : undefined
        }
      },
      tx
    );

    await recordAuditLog(
      {
        actorId: user.id,
        action: "PASSWORD_RESET_REQUESTED",
        resourceType: "User",
        resourceId: user.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress
      },
      tx
    );
  });

  return {
    message: "If the account exists, a password reset email has been queued.",
    ...(env.NODE_ENV === "test" ? { devResetToken: rawToken } : {})
  };
}

export async function resetPassword(
  input: { token: string; newPassword: string },
  meta: { requestId?: string; ipAddress?: string }
) {
  const tokenHash = sha256Hex(input.token);
  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash }
  });

  if (!record || record.usedAt || record.expiresAt < new Date()) {
    throw new BadRequestError("INVALID_RESET_TOKEN", "Password reset token is invalid or expired.");
  }

  const newHash = await bcrypt.hash(input.newPassword, env.BCRYPT_ROUNDS);

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: record.userId },
      data: { passwordHash: newHash }
    });
    await tx.passwordResetToken.update({
      where: { id: record.id },
      data: { usedAt: new Date() }
    });
    // Revoke all existing sessions on password reset
    await tx.userSession.updateMany({
      where: { userId: record.userId, revokedAt: null },
      data: { revokedAt: new Date() }
    });
    await tx.refreshToken.updateMany({
      where: { userId: record.userId, revokedAt: null },
      data: { revokedAt: new Date() }
    });
    await recordAuditLog(
      {
        actorId: record.userId,
        action: "PASSWORD_RESET_COMPLETED",
        resourceType: "User",
        resourceId: record.userId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress
      },
      tx
    );
  });

  return { message: "Password updated successfully. Please sign in again." };
}

export async function listUserSessions(userId: string) {
  return prisma.userSession.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: {
      id: true,
      userAgent: true,
      ipAddress: true,
      expiresAt: true,
      revokedAt: true,
      createdAt: true
    }
  });
}
