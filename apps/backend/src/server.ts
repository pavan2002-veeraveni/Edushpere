import type express from "express";
import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { prisma } from "./database/prisma.js";
import { closeRedis } from "./database/redis.js";
import { closeQueues } from "./queues/queueManager.js";
import { logger } from "./utils/logger.js";

const app: express.Express = createApp();

if (!process.env.VERCEL) {
  const server = app.listen(env.PORT, () => {
    logger.info("EduSphere Express API listening", {
      port: env.PORT,
      apiBase: env.API_BASE_URL
    });
  });

  let shuttingDown = false;
  const gracefulShutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info("Graceful shutdown initiated", { signal });
    server.close(async () => {
      await closeQueues();
      await closeRedis();
      await prisma.$disconnect();
      logger.info("EduSphere Express API shutdown complete");
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };

  process.on("SIGINT", () => void gracefulShutdown("SIGINT"));
  process.on("SIGTERM", () => void gracefulShutdown("SIGTERM"));
}

export default app;
