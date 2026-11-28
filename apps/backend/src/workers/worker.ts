import { LessonType, Prisma, QuestionType } from "@prisma/client";
import { Job, Worker } from "bullmq";
import { prisma } from "../database/prisma.js";
import { closeRedis, createRedisConnection } from "../database/redis.js";
import { enrollLearnerInCourse } from "../modules/enrollments/enrollments.service.js";
import { writeSandboxEmail } from "../modules/integrations/email.sandbox.js";
import { recomputeCourseProgress } from "../modules/progress/progress.service.js";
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
      } else if (event.eventType.includes("ANALYTICS")) {
        targetQueue = QUEUE_NAMES.ANALYTICS_PROCESSING;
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

async function processCsvImportJob(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  const courseId = String(payload.courseId ?? "");
  const importType = String(payload.importType ?? "");
  const actorId = typeof payload.actorId === "string" ? payload.actorId : null;
  const records = Array.isArray(payload.records)
    ? (payload.records as Array<Record<string, unknown>>)
    : [];

  if (!courseId || records.length === 0) {
    return { importedCount: 0, importType };
  }

  let importedCount = 0;

  if (importType === "QUESTIONS") {
    const assessment = await prisma.assessment.findFirst({
      where: { courseId },
      orderBy: { createdAt: "desc" }
    });
    await prisma.$transaction(async (tx) => {
      let nextSort = 0;
      if (assessment?.activeVersionId) {
        const last = await tx.assessmentQuestion.findFirst({
          where: { assessmentVersionId: assessment.activeVersionId },
          orderBy: { sortOrder: "desc" }
        });
        nextSort = last?.sortOrder ?? 0;
      }

      for (const rec of records) {
        const opts = Array.isArray(rec.options)
          ? (rec.options as Array<{ label: string; optionText: string; isCorrect: boolean }>)
          : [];
        const q = await tx.question.create({
          data: {
            courseId,
            prompt: String(rec.prompt),
            questionType: (String(rec.questionType) as QuestionType) ?? QuestionType.SINGLE_CHOICE,
            points: Number(rec.points ?? 10),
            options: {
              create: opts.map((o, idx) => ({
                label: o.label,
                optionText: o.optionText,
                isCorrect: Boolean(o.isCorrect),
                sortOrder: idx + 1
              }))
            }
          }
        });
        if (assessment?.activeVersionId) {
          nextSort += 1;
          await tx.assessmentQuestion.create({
            data: {
              assessmentVersionId: assessment.activeVersionId,
              questionId: q.id,
              sortOrder: nextSort
            }
          });
        }
        importedCount += 1;
      }

      if (actorId) {
        await tx.courseChangeHistory.create({
          data: {
            courseId,
            versionNumber: 1,
            actorId,
            changeType: "CSV_QUESTIONS_IMPORTED",
            summary: `Imported ${importedCount} question(s) via CSV worker`
          }
        });
      }
    });
  } else if (importType === "LESSONS") {
    await prisma.$transaction(async (tx) => {
      for (const rec of records) {
        const topicTitle = String(rec.topicTitle ?? "Imported Module");
        let topic = await tx.topic.findFirst({ where: { courseId, title: topicTitle } });
        if (!topic) {
          const lastTopic = await tx.topic.findFirst({
            where: { courseId },
            orderBy: { sortOrder: "desc" }
          });
          topic = await tx.topic.create({
            data: {
              courseId,
              title: topicTitle,
              sortOrder: (lastTopic?.sortOrder ?? 0) + 1
            }
          });
        }
        const desiredOrder = Number(rec.sortOrder ?? 1);
        const collision = await tx.lesson.findFirst({
          where: { topicId: topic.id, sortOrder: desiredOrder }
        });
        const finalOrder = collision
          ? ((
              await tx.lesson.findFirst({
                where: { topicId: topic.id },
                orderBy: { sortOrder: "desc" }
              })
            )?.sortOrder ?? 0) + 1
          : desiredOrder;

        await tx.lesson.create({
          data: {
            topicId: topic.id,
            title: String(rec.lessonTitle),
            lessonType: (String(rec.lessonType) as LessonType) ?? LessonType.TEXT,
            durationSeconds: Number(rec.durationSeconds ?? 300),
            sortOrder: finalOrder
          }
        });
        importedCount += 1;
      }
    });
  } else if (importType === "ENROLLMENTS") {
    for (const rec of records) {
      const email = String(rec.email ?? "").toLowerCase();
      const cohortCode = String(rec.cohortCode ?? "COHORT-2026-Q4");
      const user = await prisma.user.findUnique({ where: { email } });
      if (user) {
        try {
          await enrollLearnerInCourse({ userId: user.id, courseId, cohortCode });
          importedCount += 1;
        } catch {
          // Skip already enrolled or prerequisite-blocked rows safely
        }
      }
    }
  }

  return { importedCount, importType, courseId };
}

async function handleJob(queueName: QueueName, job: Job): Promise<Record<string, unknown>> {
  const payload = (job.data ?? {}) as Record<string, unknown>;
  logger.info("Processing background job", {
    queueName,
    jobId: job.id,
    jobName: job.name,
    attempt: job.attemptsMade + 1
  });

  if (
    queueName === QUEUE_NAMES.EMAIL_NOTIFICATIONS ||
    queueName === QUEUE_NAMES.CERTIFICATE_GENERATION
  ) {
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

  if (queueName === QUEUE_NAMES.CSV_IMPORT) {
    return processCsvImportJob(payload);
  }

  if (queueName === QUEUE_NAMES.ANALYTICS_PROCESSING) {
    const enrollmentId = typeof payload.enrollmentId === "string" ? payload.enrollmentId : null;
    if (enrollmentId) {
      await recomputeCourseProgress(enrollmentId);
    }
    return { recomputed: Boolean(enrollmentId), enrollmentId };
  }

  if (queueName === QUEUE_NAMES.INTEGRATION_WEBHOOKS) {
    const webhookEventId = typeof payload.webhookEventId === "string" ? payload.webhookEventId : null;
    if (webhookEventId) {
      await prisma.webhookEvent.updateMany({
        where: { id: webhookEventId },
        data: { processedAt: new Date() }
      });
    }
    return { verifiedWebhook: Boolean(webhookEventId), webhookEventId };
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

if (process.env.VITEST !== "true") {
  startWorkers().catch((err) => {
    logger.error("Worker startup failure", {
      error: err instanceof Error ? err.message : String(err)
    });
    process.exit(1);
  });
}

export { handleJob, processCsvImportJob };
