import { Prisma } from "@prisma/client";
import { JobsOptions, Queue } from "bullmq";
import { env } from "../config/env.js";
import { prisma } from "../database/prisma.js";
import { createRedisConnection, isRedisConfigured } from "../database/redis.js";
import { logger } from "../utils/logger.js";
import { incrementMetric } from "../utils/metrics.js";

export const QUEUE_NAMES = {
  EMAIL_NOTIFICATIONS: "email-notifications",
  CERTIFICATE_GENERATION: "certificate-generation",
  ANALYTICS_PROCESSING: "analytics-processing",
  CSV_IMPORT: "csv-import",
  ASSIGNMENT_PROCESSING: "assignment-processing",
  INTEGRATION_WEBHOOKS: "integration-webhooks"
} as const;

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

const queues = new Map<QueueName, Queue>();
let queueRedis: ReturnType<typeof createRedisConnection> | null = null;

function getQueueConnection() {
  if (!queueRedis) {
    queueRedis = createRedisConnection("bullmq-producer");
  }
  return queueRedis;
}

export function getQueue(name: QueueName): Queue {
  const existing = queues.get(name);
  if (existing) return existing;

  const queue = new Queue(name, {
    connection: getQueueConnection(),
    defaultJobOptions: {
      attempts: 4,
      backoff: {
        type: "exponential",
        delay: 1000
      },
      removeOnComplete: 200,
      removeOnFail: false
    }
  });
  queues.set(name, queue);
  return queue;
}

export async function enqueueJob(
  queueName: QueueName,
  jobName: string,
  payload: Record<string, unknown>,
  options?: { idempotencyKey?: string; delayMs?: number }
): Promise<string> {
  const jobId = options?.idempotencyKey ?? `${queueName}:${jobName}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;

  await prisma.backgroundJobRecord.upsert({
    where: { jobId },
    create: {
      queueName,
      jobId,
      jobName,
      status: "QUEUED",
      payloadJson: payload as Prisma.InputJsonValue
    },
    update: {}
  });

  if (env.NODE_ENV === "test" || !isRedisConfigured()) {
    incrementMetric("jobs_enqueued_total");
    return jobId;
  }

  try {
    const queue = getQueue(queueName);
    const jobOpts: JobsOptions = {
      jobId,
      ...(options?.delayMs ? { delay: options.delayMs } : {})
    };
    await queue.add(jobName, payload, jobOpts);
    incrementMetric("jobs_enqueued_total");
  } catch (err) {
    logger.warn("Failed to push job to Redis queue; persisted in BackgroundJobRecord", {
      queueName,
      jobId,
      error: err instanceof Error ? err.message : String(err)
    });
  }

  return jobId;
}

export async function closeQueues(): Promise<void> {
  for (const queue of queues.values()) {
    await queue.close().catch(() => {});
  }
  queues.clear();
  if (queueRedis) {
    await queueRedis.quit().catch(() => queueRedis?.disconnect());
    queueRedis = null;
  }
}
