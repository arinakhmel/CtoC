import type { Task } from '@prisma/client';

export type FeedTaskRow = Pick<
  Task,
  'id' | 'title' | 'description' | 'priceKopecks' | 'commissionKopecks' | 'netKopecks' | 'deadlineAt' | 'publishedAt'
>;

/**
 * api.md §4.12 and §4.13. No customer, status or moderation fields. `commissionKopecks` and `netKopecks` are the
 * snapshot taken at publication (US-15). A published row without a snapshot gives `null` for both and the UI shows no
 * net line: the number is never invented from today's rate. The commission and the net are only both present or both null.
 */
export const serializeFeedTask = (task: FeedTaskRow) => {
  const hasSnapshot = task.commissionKopecks !== null && task.netKopecks !== null;
  return {
    id: task.id,
    title: task.title,
    description: task.description,
    priceKopecks: task.priceKopecks,
    commissionKopecks: hasSnapshot ? task.commissionKopecks : null,
    netKopecks: hasSnapshot ? task.netKopecks : null,
    deadlineAt: task.deadlineAt.toISOString(),
    publishedAt: task.publishedAt?.toISOString() ?? null,
  };
};

/**
 * api.md §4.13. The details page of a student: the feed fields plus the optional photo (id, type, size, or null). Only this view has it:
 * the feed cards (§4.12) and the executor's lists never do. The bytes are downloaded with `GET /api/files/:fileId`.
 */
export const serializeDetailsTask = (task: FeedTaskRow & { photoFile: { id: string; mime: string; sizeBytes: number } | null }) => ({
  ...serializeFeedTask(task),
  photo: task.photoFile ? { id: task.photoFile.id, mime: task.photoFile.mime, sizeBytes: task.photoFile.sizeBytes } : null,
});

/** api.md §4.4. The customer's own view of a task they just created. */
export const serializeOwnTask = (task: Pick<Task, 'id' | 'title' | 'description' | 'priceKopecks' | 'deadlineAt' | 'status' | 'createdAt'>) => ({
  id: task.id,
  title: task.title,
  description: task.description,
  priceKopecks: task.priceKopecks,
  deadlineAt: task.deadlineAt.toISOString(),
  status: task.status,
  createdAt: task.createdAt.toISOString(),
});

/** api.md §4.13a. The executor's view: the feed fields plus `status` and `assignedAt`. Still no customer or moderation fields. */
export const serializeWorkTask = (task: FeedTaskRow & Pick<Task, 'status' | 'assignedAt'>) => ({
  ...serializeFeedTask(task),
  status: task.status,
  assignedAt: task.assignedAt?.toISOString() ?? null,
});

export type MyTaskRow = Pick<Task, 'id' | 'title' | 'priceKopecks' | 'deadlineAt' | 'status'> & { _count: { applications: number } };

/** api.md §4.13b (US-50). The customer's own task in the list: status, price, deadline and the number of applications. */
export const serializeMyTask = (task: MyTaskRow) => ({
  id: task.id,
  title: task.title,
  priceKopecks: task.priceKopecks,
  deadlineAt: task.deadlineAt.toISOString(),
  status: task.status,
  applicationsCount: task._count.applications,
});

export type ModTaskRow = Pick<Task, 'id' | 'title' | 'description' | 'priceKopecks' | 'deadlineAt' | 'status' | 'moderationReason' | 'createdAt'> & {
  customer: { id: string; displayName: string };
  photoFile: { id: string; mime: string; sizeBytes: number } | null;
};

/** api.md §4.14a. The moderator's view: the customer by name and id, never the email; the reason of a rejection. */
export const serializeModTask = (task: ModTaskRow) => ({
  id: task.id,
  title: task.title,
  description: task.description,
  priceKopecks: task.priceKopecks,
  deadlineAt: task.deadlineAt.toISOString(),
  customer: { id: task.customer.id, displayName: task.customer.displayName },
  status: task.status,
  moderationReason: task.moderationReason,
  photo: task.photoFile ? { id: task.photoFile.id, mime: task.photoFile.mime, sizeBytes: task.photoFile.sizeBytes } : null,
  createdAt: task.createdAt.toISOString(),
});
