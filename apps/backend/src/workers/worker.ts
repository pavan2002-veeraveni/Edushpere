import { Prisma } from "@prisma/client";
import { Job, Worker } from "bullmq";
import { prisma } from "../database/prisma.js";
import { closeRedis, createRedisConnection } from "../database/redis.js";
import { writeSandboxEmail } from "../modules/integrations/email.sandbox.js";
import { QUEUE_NAMES, QueueName, closeQueues, enqueueJob } from "../queues/queueManager.js";
import { logger } from "../utils/logger.js";

const workers: Worker[] = [];
let outboxTimer: NodeJS.Timeout | null = null;
let isShuttingDown = false;

async function processOutboxBatch(): Promise<void> {
  if (isShuttingDown) return;
  const pending = await prisma.outboxEvent.findMany({
    where: { status: "PENDING" },
    orderBy: { createdAt: "asc" },
    take: 25
  });

  for (const event of pending) {
    try {
      let targetQueue: QueueName = QUEUE_NAMES.EMAIL_NOTIFICATIONS;
      if (event.eventType === "ASSIGNMENT_PROCESSING") {
        targetQueue = QUEUE_NAMES.ASSIGNMENT_PROCESSING;
      } else if (event.eventType.includes("CERTIFICATE")) {
        targetQueue = QUEUE_NAMES.CERTIFICATE_GENERATION;
      }

      await enqueueJob(
        targetQueue,
        event.eventType,
        (event.payloadJson as Record<string, unknown>) ?? {},
        { idempotencyKey: `outbox:${event.idempotencyKey}` }
      );

      await prisma.outboxEvent.update({
        where: { id: event.id },
        data: { status: "PUBLISHED", publishedAt: new Date() }
      });
    } catch (err) {
      await prisma.outboxEvent.update({
        where: { id: event.id },
        data: {
          retryCount: { increment: 1 },
          lastError: err instanceof Error ? err.message : String(err),
          ...(event.retryCount >= 5 ? { status: "FAILED" } : {})
        }
      });
    }
  }
}

async function handleJob(queueName: QueueName, job: Job): Promise<Record<string, unknown>> {
  const payload = (job.data ?? {}) as Record<string, unknown>;
  logger.info("Processing background job", {
    queueName,
    jobId: job.id,
    jobName: job.name,
    attempt: job.attemptsMade + 1
  });

  if (queueName === QUEUE_NAMES.EMAIL_NOTIFICATIONS || queueName === QUEUE_NAMES.CERTIFICATE_GENERATION) {
    const email = typeof payload.email === "string" ? payload.email : "learner@edusphere.local";
    const fullName = typeof payload.fullName === "string" ? payload.fullName : "Learner";
    const userId = typeof payload.userId === "string" ? payload.userId : null;
    const subject = `[EduSphere] ${job.name.replace(/_/g, " ")}`;
    const bodyText = `Hello ${fullName},\n\nEvent: ${job.name}\nDetails: ${JSON.stringify(payload)}`;

    const mailResult = await writeSandboxEmail({
      to: email,
      subject,
      bodyText,
      eventType: job.name,
      ...(job.name === "EMAIL_ENROLLMENT_CONFIRMED"
        ? {
            calendarIcs: {
              uid: `${job.id}@edusphere.local`,
              summary: `Course Kickoff: ${String(payload.courseTitle ?? "EduSphere Course")}`,
              description: "Scheduled study orientation session from EduSphere Calendar Sandbox.",
              startsAtIso: new Date(Date.now() + 86400000).toISOString(),
              endsAtIso: new Date(Date.now() + 90000000).toISOString()
            }
          }
        : {})
    });

    if (userId) {
      await prisma.notification.create({
        data: {
          userId,
          type: job.name,
          title: subject,
          body: `Notification dispatched for ${job.name}.`,
          payloadJson: payload as Prisma.InputJsonValue
        }
      });
    }

    return { dispatched: true, ...mailResult };
  }

  if (queueName === QUEUE_NAMES.ASSIGNMENT_PROCESSING) {
    const submissionId = typeof payload.submissionId === "string" ? payload.submissionId : null;
    if (submissionId) {
      await prisma.assignmentSubmission.updateMany({
        where: { id: submissionId, status: "SUBMITTED" },
        data: { status: "UNDER_REVIEW" }
      });
    }
    return { processed: true, submissionId };
  }

  return { handled: true, queueName, jobName: job.name };
}

function registerWorker(queueName: QueueName): void {
  const connection = createRedisConnection(`worker:${queueName}`);
  const worker = new Worker(
    queueName,
    async (job) => {
      await prisma.backgroundJobRecord.updateMany({
        where: { jobId: String(job.id) },
        data: { status: "ACTIVE", attemptsMade: job.attemptsMade + 1 }
      });
      return handleJob(queueName, job);
    },
    { connection, concurrency: 5 }
  );

  worker.on("completed", async (job, result) => {
    await prisma.backgroundJobRecord
      .updateMany({
        where: { jobId: String(job.id) },
        data: {
          status: "COMPLETED",
          resultJson: (result ?? {}) as Prisma.InputJsonValue,
          completedAt: new Date()
        }
      })
      .catch(() => {});
  });

  worker.on("failed", async (job, err) => {
    if (!job) return;
    const isFinalFailure = job.attemptsMade >= (job.opts.attempts ?? 4);
    await prisma.backgroundJobRecord
      .updateMany({
        where: { jobId: String(job.id) },
        data: {
          status: isFinalFailure ? "DEAD_LETTER" : "FAILED",
          attemptsMade: job.attemptsMade,
          failedReason: err.message
        }
      })
      .catch(() => {});
    logger.error("Background job failed", {
      queueName,
      jobId: job.id,
      attemptsMade: job.attemptsMade,
      deadLetter: isFinalFailure,
      error: err.message
    });
  });

  workers.push(worker);
}

async function startWorkers(): Promise<void> {
  Object.values(QUEUE_NAMES).forEach(registerWorker);
  outboxTimer = setInterval(() => {
    processOutboxBatch().catch((err) =>
      logger.error("Outbox relay error", { error: err instanceof Error ? err.message : String(err) })
    );
  }, 2000);
  await processOutboxBatch();
  logger.info("EduSphere BullMQ workers and outbox relay started");
}

async function shutdown(signal: string): Promise<void> {
  if (isShuttingDown) return;
  isShuttingDown = true;
  logger.info("Shutting down worker gracefully", { signal });
  if (outboxTimer) clearInterval(outboxTimer);
  await Promise.all(workers.map((w) => w.close().catch(() => {})));
  await closeQueues();
  await closeRedis();
  await prisma.$disconnect();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

startWorkers().catch((err) => {
  logger.error("Worker startup failure", { error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
