import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import swaggerUi from "swagger-ui-express";
import { env } from "./config/env.js";
import { checkDatabaseHealth } from "./database/prisma.js";
import { checkRedisHealth } from "./database/redis.js";
import { openApiSpec } from "./docs/openapi.js";
import { csrfProtection } from "./middleware/auth.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import { requestContextMiddleware } from "./middleware/requestContext.js";
import { adminRouter } from "./modules/admin/admin.routes.js";
import { analyticsRouter } from "./modules/analytics/analytics.routes.js";
import { assessmentsRouter } from "./modules/assessments/assessments.routes.js";
import { assignmentsRouter } from "./modules/assignments/assignments.routes.js";
import { attemptsRouter } from "./modules/attempts/attempts.routes.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { certificatesRouter } from "./modules/certificates/certificates.routes.js";
import { coursesRouter } from "./modules/courses/courses.routes.js";
import { enrollmentsRouter } from "./modules/enrollments/enrollments.routes.js";
import { gradingRouter } from "./modules/grading/grading.routes.js";
import { integrationsRouter } from "./modules/integrations/integrations.routes.js";
import { lessonsRouter } from "./modules/lessons/lessons.routes.js";
import { notificationsRouter } from "./modules/notifications/notifications.routes.js";
import { progressRouter } from "./modules/progress/progress.routes.js";
import { rolesRouter } from "./modules/roles/roles.routes.js";
import { submissionsRouter } from "./modules/submissions/submissions.routes.js";
import { topicsRouter } from "./modules/topics/topics.routes.js";
import { usersRouter } from "./modules/users/users.routes.js";
import { checkAnalyticsHealth } from "./utils/analyticsClient.js";
import { renderPrometheusMetrics } from "./utils/metrics.js";

export function createApp() {
  const app = express();

  app.set("trust proxy", 1);
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  const allowedOrigins = Array.from(
    new Set(
      [
        ...env.CORS_ORIGIN.split(",").map((o) => o.trim()),
        process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "",
        process.env.VERCEL_BRANCH_URL ? `https://${process.env.VERCEL_BRANCH_URL}` : "",
        process.env.VERCEL_PROJECT_PRODUCTION_URL
          ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
          : ""
      ].filter(Boolean)
    )
  );
  app.use(
    cors({
      origin: allowedOrigins,
      credentials: true
    })
  );
  app.use(cookieParser());
  app.use(express.json({ limit: "2mb" }));
  app.use(express.urlencoded({ extended: true, limit: "2mb" }));
  app.use(requestContextMiddleware);
  app.use(csrfProtection);

  if (env.NODE_ENV !== "test") {
    app.use(
      "/api/v1/auth",
      rateLimit({
        windowMs: 60 * 1000,
        max: 40,
        standardHeaders: true,
        legacyHeaders: false
      })
    );
    app.use(
      "/api/v1",
      rateLimit({
        windowMs: 60 * 1000,
        max: 300,
        standardHeaders: true,
        legacyHeaders: false
      })
    );
  }

  app.get("/api/v1/health", (_req, res) => {
    res.json({
      success: true,
      service: "edusphere-backend",
      version: "1.0.0",
      status: "ok",
      uptimeSeconds: Math.round(process.uptime())
    });
  });

  app.get("/api/v1/ready", async (_req, res) => {
    const [database, redis, analytics] = await Promise.all([
      checkDatabaseHealth(),
      checkRedisHealth(),
      checkAnalyticsHealth()
    ]);
    const ready = database && (env.NODE_ENV === "test" || redis);
    res.status(ready ? 200 : 503).json({
      success: ready,
      checks: {
        database: database ? "ok" : "down",
        redis: redis ? "ok" : "down",
        analytics: analytics ? "ok" : "degraded"
      }
    });
  });

  app.get("/api/v1/metrics", (_req, res) => {
    res.setHeader("Content-Type", "text/plain; version=0.0.4");
    res.send(renderPrometheusMetrics());
  });

  app.get("/api/v1/openapi.json", (_req, res) => {
    res.json(openApiSpec);
  });
  app.use(
    "/api/v1/docs",
    swaggerUi.serveWithOptions({ redirect: false }),
    swaggerUi.setup(openApiSpec)
  );

  // Domain Routers
  app.use("/api/v1/auth", authRouter);
  app.use("/api/v1/users", usersRouter);
  app.use("/api/v1/roles", rolesRouter);
  app.use("/api/v1/courses", coursesRouter);
  app.use("/api/v1", topicsRouter);
  app.use("/api/v1", lessonsRouter);
  app.use("/api/v1", enrollmentsRouter);
  app.use("/api/v1", progressRouter);
  app.use("/api/v1", assessmentsRouter);
  app.use("/api/v1", attemptsRouter);
  app.use("/api/v1", assignmentsRouter);
  app.use("/api/v1", submissionsRouter);
  app.use("/api/v1", gradingRouter);
  app.use("/api/v1", certificatesRouter);
  app.use("/api/v1/notifications", notificationsRouter);
  app.use("/api/v1/integrations", integrationsRouter);
  app.use("/api/v1/analytics", analyticsRouter);
  app.use("/api/v1", adminRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
