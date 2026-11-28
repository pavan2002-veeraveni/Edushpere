import { NextFunction, Request, Response } from "express";
import { v4 as uuidv4 } from "uuid";
import { logger } from "../utils/logger.js";
import { incrementMetric } from "../utils/metrics.js";

export function requestContextMiddleware(req: Request, res: Response, next: NextFunction): void {
  const requestId = req.header("x-request-id") ?? uuidv4();
  const correlationId = req.header("x-correlation-id") ?? requestId;
  const startedAt = Date.now();

  res.locals.requestId = requestId;
  res.locals.correlationId = correlationId;
  res.setHeader("X-Request-Id", requestId);
  res.setHeader("X-Correlation-Id", correlationId);

  incrementMetric("http_requests_total");

  res.on("finish", () => {
    const durationMs = Date.now() - startedAt;
    if (res.statusCode >= 500) {
      incrementMetric("http_errors_total");
    }
    logger.info("http_request", {
      requestId,
      correlationId,
      method: req.method,
      path: req.originalUrl,
      statusCode: res.statusCode,
      durationMs,
      userId: req.user?.id ?? null
    });
  });

  next();
}
