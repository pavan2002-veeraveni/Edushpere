import { Prisma } from "@prisma/client";
import { prisma } from "../../database/prisma.js";

export interface AuditEntryInput {
  actorId?: string | null;
  action: string;
  resourceType: string;
  resourceId: string;
  requestId?: string | null;
  ipAddress?: string | null;
  beforeJson?: unknown;
  afterJson?: unknown;
}

export async function recordAuditLog(
  entry: AuditEntryInput,
  tx?: Prisma.TransactionClient
): Promise<void> {
  const db = tx ?? prisma;
  await db.auditLog.create({
    data: {
      actorId: entry.actorId ?? null,
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId,
      requestId: entry.requestId ?? null,
      ipAddress: entry.ipAddress ?? null,
      beforeJson: (entry.beforeJson ?? undefined) as Prisma.InputJsonValue | undefined,
      afterJson: (entry.afterJson ?? undefined) as Prisma.InputJsonValue | undefined
    }
  });
}

export async function recordOutboxEvent(
  input: {
    aggregateType: string;
    aggregateId: string;
    eventType: string;
    idempotencyKey: string;
    payload: Record<string, unknown>;
  },
  tx?: Prisma.TransactionClient
): Promise<void> {
  const db = tx ?? prisma;
  await db.outboxEvent.upsert({
    where: { idempotencyKey: input.idempotencyKey },
    create: {
      aggregateType: input.aggregateType,
      aggregateId: input.aggregateId,
      eventType: input.eventType,
      idempotencyKey: input.idempotencyKey,
      payloadJson: input.payload as Prisma.InputJsonValue,
      status: "PENDING"
    },
    update: {}
  });
}
