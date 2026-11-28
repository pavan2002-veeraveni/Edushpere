import { Prisma } from "@prisma/client";
import { NextFunction, Request, Response } from "express";
import multer from "multer";
import { ZodError } from "zod";
import { AppError } from "../common/errors.js";
import { env } from "../config/env.js";
import { logger } from "../utils/logger.js";

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    success: false,
    requestId: res.locals.requestId ?? null,
    error: {
      code: "ROUTE_NOT_FOUND",
      message: `Cannot ${req.method} ${req.originalUrl}`
    }
  });
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const requestId = res.locals.requestId ?? null;

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      requestId,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {})
      }
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(422).json({
      success: false,
      requestId,
      error: {
        code: "VALIDATION_ERROR",
        message: "Validation failed",
        details: err.flatten().fieldErrors
      }
    });
    return;
  }

  if (err instanceof multer.MulterError) {
    res.status(400).json({
      success: false,
      requestId,
      error: {
        code: "FILE_UPLOAD_ERROR",
        message: err.message
      }
    });
    return;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      res.status(409).json({
        success: false,
        requestId,
        error: {
          code: "UNIQUE_CONSTRAINT_VIOLATION",
          message: "A record with the same unique key already exists.",
          details: err.meta
        }
      });
      return;
    }
    if (err.code === "P2025") {
      res.status(404).json({
        success: false,
        requestId,
        error: {
          code: "RECORD_NOT_FOUND",
          message: "Requested database record was not found."
        }
      });
      return;
    }
  }

  logger.error("Unhandled exception", {
    requestId,
    method: req.method,
    path: req.originalUrl,
    error: err instanceof Error ? err.message : String(err),
    stack: env.NODE_ENV === "development" && err instanceof Error ? err.stack : undefined
  });

  res.status(500).json({
    success: false,
    requestId,
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected internal server error occurred."
    }
  });
}
