import type { Prisma } from '@prisma/client';
import { LIMITS } from '@ctoc/shared';
import { prisma } from '../../platform/db';
import { mergeUnreadFirst } from './domain';

/** US-21. Runs on the transaction client of the business action, so the notification commits or rolls back with it (INV-23). */
export const insertNotification = (tx: Prisma.TransactionClient, data: Prisma.NotificationUncheckedCreateInput) =>
  tx.notification.create({ data });

/**
 * Ids are UUIDv7, so they sort by time. With `after`: only the rows newer than that id, newest first (polling).
 * Without it: every unread row first (up to the unread cap, newest first), then the newest read rows up to `limit`.
 * An old unread notification is therefore always listed (US-21 sc.3), however many newer read ones exist.
 */
export async function listNotificationsOfUser(userId: string, limit: number, after?: string) {
  if (after) {
    return prisma.notification.findMany({ where: { userId, id: { gt: after } }, orderBy: { id: 'desc' }, take: limit });
  }
  const unread = await prisma.notification.findMany({
    where: { userId, readAt: null },
    orderBy: { id: 'desc' },
    take: LIMITS.notificationsPage.unreadMax,
  });
  const read = await prisma.notification.findMany({
    where: { userId, readAt: { not: null } },
    orderBy: { id: 'desc' },
    take: limit,
  });
  return mergeUnreadFirst(unread, read);
}

/** A conditional update: only the recipient's unread row changes (ADR-0007). `count` 0 means it was already read or is not theirs. */
export const markNotificationRead = (userId: string, id: string, now: Date) =>
  prisma.notification.updateMany({ where: { id, userId, readAt: null }, data: { readAt: now } });

export const notificationExistsForUser = async (userId: string, id: string): Promise<boolean> =>
  (await prisma.notification.count({ where: { id, userId } })) > 0;

/** Is there already an unread chat notification of this task for the user? Then a new message adds no second one. */
export const hasUnreadMessageNotification = async (tx: Prisma.TransactionClient, userId: string, taskId: string): Promise<boolean> =>
  (await tx.notification.count({
    where: { userId, type: 'message_received', readAt: null, payloadJson: { contains: `"taskId":${JSON.stringify(taskId)}` } },
  })) > 0;

/** The address of a user, for an email sent after a commit (api.md §4.3b). Never part of any response. */
export const findEmailOfUser = async (userId: string): Promise<string | null> =>
  (await prisma.user.findUnique({ where: { id: userId }, select: { email: true } }))?.email ?? null;
