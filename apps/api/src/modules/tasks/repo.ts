import { Prisma } from '@prisma/client';
import { prisma } from '../../platform/db';
import { LIMITS, RESULT_EDITABLE_STATUSES, type ModTaskStatus } from '@ctoc/shared';
import { ACCEPTABLE_STATUS, ASSIGNABLE_STATUS, CANCELLABLE_BY_OWNER, CANCELLED, CHAT_OPEN_STATUSES, DONE, IN_PROGRESS, IN_REVIEW, MODERATABLE_STATUS, PUBLISHED, REJECTED, REVISION, TASK_PHOTO } from './domain';

/**
 * INV-06: the feed holds only published tasks that have no executor and a future deadline.
 * `publishedAt` is always set when a task is published, the extra condition only keeps the keyset order total.
 */
const feedWhere = (now: Date): Prisma.TaskWhereInput => ({
  status: 'published',
  executorId: null,
  deadlineAt: { gt: now },
  publishedAt: { not: null },
});

/**
 * The columns of a feed card and of the details page. The commission snapshot (US-15) is read as stored: it was taken
 * at publication, so the card shows what will be paid (NFR-20). It is never recomputed from today's rate.
 */
const cardSelect = {
  id: true,
  title: true,
  description: true,
  priceKopecks: true,
  commissionKopecks: true,
  netKopecks: true,
  deadlineAt: true,
  publishedAt: true,
} satisfies Prisma.TaskSelect;

/** US-13. One task as the student may open it: the same visibility as the feed (INV-06). Anything else is absent. */
export const findOpenTask = (id: string, now: Date) =>
  prisma.task.findFirst({ where: { id, ...feedWhere(now) }, select: { ...cardSelect, photoFile: { select: { id: true, mime: true, sizeBytes: true } } } });

/** api.md §4.4a. Is this file the photo of a task a student can open right now (the feed rule, INV-06)? Only then a student may download it. */
export const isPhotoOfOpenTask = async (fileId: string, now: Date): Promise<boolean> =>
  (await prisma.task.count({ where: { photoFileId: fileId, ...feedWhere(now) } })) > 0;

/**
 * US-18. Runs on the transaction client. A conditional write, not a read: it takes the SQLite write lock at the first
 * statement of the transaction (a deferred BEGIN would otherwise lock only at the insert, after the check), and its
 * number of rows it changed says whether the task is still open at this moment (ADR-0007 §1). It is raw SQL that sets
 * `status` to the value the row already has, so that `updatedAt` is not touched: an application is not a change of the
 * task. The conditions are those of `feedWhere` (INV-06); dates are stored as integer milliseconds.
 */
export const lockOpenTask = async (tx: Prisma.TransactionClient, id: string, now: Date): Promise<number> =>
  tx.$executeRaw`UPDATE "tasks" SET "status" = "status"
    WHERE "id" = ${id} AND "status" = ${ASSIGNABLE_STATUS} AND "executor_id" IS NULL AND "deadline_at" > ${now.getTime()} AND "published_at" IS NOT NULL`;

/** Any task that was published, even if it has left the feed since (assigned, expired), so paging never breaks mid-way. */
export const findFeedCursor = (id: string) =>
  prisma.task.findFirst({ where: { id, publishedAt: { not: null } }, select: { id: true, publishedAt: true } });

/** Newest first. Keyset pagination on (publishedAt, id), so a task published meanwhile never shifts a page. */
export function listFeed(now: Date, limit: number, after?: { id: string; publishedAt: Date }) {
  const where: Prisma.TaskWhereInput = after
    ? {
        AND: [
          feedWhere(now),
          { OR: [{ publishedAt: { lt: after.publishedAt } }, { publishedAt: after.publishedAt, id: { lt: after.id } }] },
        ],
      }
    : feedWhere(now);
  return prisma.task.findMany({
    where,
    orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
    take: limit + 1, // one extra row tells whether there is a next page
    select: cardSelect,
  });
}

/** US-16. Runs on the transaction client of the service (ADR-0007). */
export const insertTask = (tx: Prisma.TransactionClient, data: Prisma.TaskUncheckedCreateInput) => tx.task.create({ data });

/** US-22. The card of a task for its executor: the feed fields plus the status and the time of assignment. */
const workSelect = { ...cardSelect, status: true, assignedAt: true } satisfies Prisma.TaskSelect;

/** US-22 sc.1. One task as its executor may open it, in any state (it has left the feed once assigned). Anyone else gets nothing. */
export const findTaskOfExecutor = (id: string, executorId: string) => prisma.task.findFirst({ where: { id, executorId }, select: workSelect });

/** US-22 sc.1. «Мої активні завдання»: the tasks of this executor, last assigned first, capped (OQ-29). */
export const listTasksOfExecutor = (executorId: string, limit: number) =>
  prisma.task.findMany({ where: { executorId }, orderBy: [{ assignedAt: 'desc' }, { id: 'desc' }], take: limit, select: workSelect });

/**
 * US-35 (A-07). The tasks this executor was paid for: only `done` ones, with the price split snapshot taken at publication and
 * the time of completion. Newest payment first, capped like «Мої активні завдання». Nothing here is recalculated.
 */
export const listDoneTasksOfExecutor = (executorId: string, limit: number) =>
  prisma.task.findMany({
    where: { executorId, status: 'done' },
    orderBy: [{ completedAt: 'desc' }, { id: 'desc' }],
    take: limit,
    select: { id: true, title: true, priceKopecks: true, commissionKopecks: true, netKopecks: true, completedAt: true },
  });

/** US-22 sc.2. The owner's row, to tell "not found" from "not yours" and to explain a refusal. */
export const findTaskForDelete = (id: string) =>
  prisma.task.findUnique({ where: { id }, select: { id: true, customerId: true, status: true, executorId: true } });

/**
 * US-50 sc.1. The tasks of one customer in every state, newest first, with the number of applications of each. Only rows of
 * `customerId` are read, so there is no other customer's task to hide (sc.2).
 */
export const listTasksOfCustomer = (customerId: string, limit: number) =>
  prisma.task.findMany({
    where: { customerId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit,
    select: { id: true, title: true, priceKopecks: true, deadlineAt: true, status: true, _count: { select: { applications: true } } },
  });

/**
 * US-22 sc.2 (INV-13, ADR-0007). A conditional update: it cancels only an own task with no executor in a cancellable
 * state. `count` 0 means the task changed or never qualified, and the caller answers 409.
 */
export const cancelTaskWithoutExecutor = (tx: Prisma.TransactionClient, id: string, customerId: string, now: Date) =>
  tx.task.updateMany({
    where: { id, customerId, executorId: null, status: { in: [...CANCELLABLE_BY_OWNER] } },
    data: { status: CANCELLED, cancelledAt: now },
  });

export const findTaskState = (tx: Prisma.TransactionClient, id: string) =>
  tx.task.findUnique({ where: { id }, select: { executorId: true } });

/** US-23. Who may chat on a task and in which state it is. */
export const findChatTask = (id: string) =>
  prisma.task.findUnique({ where: { id }, select: { id: true, customerId: true, executorId: true, status: true } });

/**
 * US-23 (INV-22, ADR-0007). A conditional write, not a read: it takes the SQLite write lock first and the number of rows
 * it changed says that the sender is the owner or the executor and the chat is still open at this moment. Zero rows means
 * it closed meanwhile. It sets `status` to the value the row already has, and is raw SQL so that `updatedAt` is not
 * touched: chat traffic must not look like a change of the task.
 */
export const lockChatTask = (tx: Prisma.TransactionClient, id: string, userId: string): Promise<number> =>
  tx.$executeRaw`UPDATE "tasks" SET "status" = "status"
    WHERE "id" = ${id} AND "status" IN (${Prisma.join([...CHAT_OPEN_STATUSES])}) AND ("customer_id" = ${userId} OR "executor_id" = ${userId})`;

/** US-24. The owner's row of a task, to check ownership and to head the candidate list. */
/** US-47. On the transaction client: who owns the task and what it is called, for the notification written in the same transaction. */
export const findTaskOwnerAndTitle = (tx: Prisma.TransactionClient, id: string) =>
  tx.task.findUniqueOrThrow({ where: { id }, select: { id: true, customerId: true, title: true } });

export const findTaskOwnerView = (id: string) =>
  prisma.task.findUnique({ where: { id }, select: { id: true, customerId: true, title: true, status: true, priceKopecks: true, executorId: true, deadlineAt: true, moderationReason: true } });

/**
 * US-25 sc.1, sc.2 (INV-10, ADR-0007). The one conditional update that gives a task its executor: only the owner's task, still
 * published, with no executor and a deadline in the future. It also matches the price that the escrow will take, so the amount
 * held is tied to the row that is updated (INV-11): a price that changed since it was read gives `count` 0. `count` 0 means
 * another select won, the task is not open, or the price changed.
 */
export const assignTaskTx = (tx: Prisma.TransactionClient, id: string, customerId: string, executorId: string, priceKopecks: number, now: Date) =>
  tx.task.updateMany({
    where: { id, customerId, status: ASSIGNABLE_STATUS, executorId: null, priceKopecks, deadlineAt: { gt: now } },
    data: { status: IN_PROGRESS, executorId, assignedAt: now },
  });

/** US-27. Who owns and who executes a task, and its state, for the delivery module. */
export const findDeliveryTask = (id: string) =>
  prisma.task.findUnique({ where: { id }, select: { id: true, customerId: true, executorId: true, title: true, status: true } });

/**
 * US-27 (INV-14, INV-16, ADR-0007). A conditional write that takes the write lock first: the number of rows it changed says
 * that the caller is the executor and the task still accepts result files at this moment. Zero rows means it moved on
 * (submitted, accepted) since the read. Same-value raw SQL, so `updatedAt` is not touched.
 */
export const lockDeliveryTask = (tx: Prisma.TransactionClient, id: string, executorId: string): Promise<number> =>
  tx.$executeRaw`UPDATE "tasks" SET "status" = "status"
    WHERE "id" = ${id} AND "executor_id" = ${executorId} AND "status" IN (${Prisma.join([...RESULT_EDITABLE_STATUSES])})`;

/**
 * US-28 sc.1, sc.3 (INV-15, ADR-0007). The one conditional update that submits a result: only the executor's task, still in
 * `in_progress` or `revision`. `count` 0 means the task is already under review, or in a state that has no result to submit.
 */
export const submitTaskTx = (tx: Prisma.TransactionClient, id: string, executorId: string) =>
  tx.task.updateMany({
    where: { id, executorId, status: { in: [...RESULT_EDITABLE_STATUSES] } },
    data: { status: IN_REVIEW },
  });


/**
 * US-31 sc.1, sc.3 (INV-18, ADR-0007). The one conditional update that accepts a result: only the owner's task, still `in_review`.
 * `count` 0 means the deal is already closed, or the task is not under review: the caller reads the status to say which.
 */
export const completeTaskTx = (tx: Prisma.TransactionClient, id: string, ownerId: string, now: Date) =>
  tx.task.updateMany({
    where: { id, customerId: ownerId, status: ACCEPTABLE_STATUS },
    data: { status: DONE, completedAt: now },
  });

/** US-31. What the accept needs from the task it just closed: the executor, the texts for the record, and the price split taken at publication. */
export const findAcceptedTaskFacts = (tx: Prisma.TransactionClient, id: string) =>
  tx.task.findUniqueOrThrow({
    where: { id },
    select: { id: true, title: true, description: true, executorId: true, priceKopecks: true, commissionKopecks: true, netKopecks: true, completedAt: true },
  });

/**
 * US-32 sc.1, sc.2 (INV-17, ADR-0007). The one conditional update that returns a result: only the owner's task, still
 * `in_review`. `count` 0 means the deal is closed, or the task is not under review: the caller reads the status to say which.
 */
export const returnTaskTx = (tx: Prisma.TransactionClient, id: string, ownerId: string) =>
  tx.task.updateMany({
    where: { id, customerId: ownerId, status: ACCEPTABLE_STATUS },
    data: { status: REVISION },
  });

/** US-40. The moderator's queue: oldest first, at most `LIMITS.taskQueueMax` (api.md §4.14a). */
export const modTaskInclude = {
  customer: { select: { id: true, displayName: true } },
  photoFile: { select: { id: true, mime: true, sizeBytes: true } },
} satisfies Prisma.TaskInclude;
export const listTasksForModeration = (status: ModTaskStatus) =>
  prisma.task.findMany({ where: { status }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: LIMITS.taskQueueMax, include: modTaskInclude });
export const findModTaskTx = (tx: Prisma.TransactionClient, id: string) =>
  tx.task.findUnique({ where: { id }, include: modTaskInclude });

/** US-40/S1. The stored rate as it is, or null when the row does not exist yet (US-03 is not built). The caller checks the range. */
export const findCommissionBpSetting = async (tx: Prisma.TransactionClient): Promise<number | null> =>
  (await tx.setting.findUnique({ where: { key: 'commission_bp' } }))?.value ?? null;

/** US-40/S1 (INV-24, ADR-0007). One conditional write: only a task still waiting is published, and the snapshot is written with the status. */
export const publishTaskTx = (
  tx: Prisma.TransactionClient,
  id: string,
  snapshot: { commissionBp: number; commissionKopecks: number; netKopecks: number },
  now: Date,
) =>
  tx.task.updateMany({
    where: { id, status: MODERATABLE_STATUS },
    data: { status: PUBLISHED, publishedAt: now, ...snapshot },
  });

/** US-40/S2. Same rule: only a task still waiting is rejected; the reason is stored. No snapshot. */
export const rejectTaskTx = (tx: Prisma.TransactionClient, id: string, reason: string) =>
  tx.task.updateMany({ where: { id, status: MODERATABLE_STATUS }, data: { status: REJECTED, moderationReason: reason } });

export const insertTaskAuditEvent = (tx: Prisma.TransactionClient, data: { actorId: string | null; action: string; entityId: string; data: Record<string, unknown> }) =>
  tx.auditEvent.create({ data: { actorId: data.actorId, action: data.action, entity: 'task', entityId: data.entityId, dataJson: JSON.stringify(data.data) } });

/** api.md §4.4a. The photo the customer uploaded and has not attached to a task yet: theirs, of the right kind, not deleted. */
export const findUnusedTaskPhotoTx = (tx: Prisma.TransactionClient, id: string, ownerId: string) =>
  tx.file.findFirst({ where: { id, ownerId, kind: TASK_PHOTO, deletedAt: null, taskPhotoOf: null }, select: { id: true } });

export const insertTaskPhotoFile = (data: { ownerId: string; storageKey: string; originalName: string; mime: string; sizeBytes: number; sha256: string }) =>
  prisma.file.create({ data: { ...data, kind: TASK_PHOTO } });

/** The task as the Telegram post shows it, with the stored photo to send. */
export const findTaskForTelegram = (id: string) =>
  prisma.task.findUnique({ where: { id }, include: { customer: { select: { id: true, displayName: true } }, photoFile: { select: { storageKey: true, mime: true, originalName: true } } } });
