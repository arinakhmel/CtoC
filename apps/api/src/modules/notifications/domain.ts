import {
  applicationReceivedPayloadSchema,
  executorSelectedPayloadSchema,
  messageReceivedPayloadSchema,
  resultAcceptedPayloadSchema,
  resultReturnedPayloadSchema,
  resultSubmittedPayloadSchema,
  taskPublishedPayloadSchema,
  taskRejectedPayloadSchema,
  verificationApprovedPayloadSchema,
  verificationRejectedPayloadSchema,
  type ApplicationReceivedPayload,
  type ExecutorSelectedPayload,
  type MessageReceivedPayload,
  type VerificationRejectedPayload,
  type ResultAcceptedPayload,
  type ResultReturnedPayload,
  type ResultSubmittedPayload,
  type TaskPublishedPayload,
  type TaskRejectedPayload,
} from '@ctoc/shared';

/**
 * US-33: «Замовник повернув результат на доопрацювання за завданням «[Назва]»». The title replaces the placeholder. The comment of
 * the customer is NOT in the notification or its payload: it is shown on the task card, where it stays while the task is in revision.
 */
export const resultReturnedText = (taskTitle: string): string => `Замовник повернув результат на доопрацювання за завданням «${taskTitle}»`;

export const resultReturnedPayload = (task: { id: string; title: string }): ResultReturnedPayload => ({
  taskId: task.id,
  taskTitle: task.title,
});

/**
 * US-30 sc.1 [AC]: «Ваш результат прийнято замовником! Оплату нараховано». A fixed text: the title of the task is kept in the
 * payload only. «Оплату нараховано» is true only if the transaction that creates this notification also credited the payout
 * (INV-18), which is the accept of US-31.
 */
export const RESULT_ACCEPTED_TEXT = 'Ваш результат прийнято замовником! Оплату нараховано';

export const resultAcceptedPayload = (task: { id: string; title: string }): ResultAcceptedPayload => ({
  taskId: task.id,
  taskTitle: task.title,
});

/** US-47 sc.1 [AC]: «Новий відгук на завдання «[Назва]»». The title replaces the placeholder. */
export const applicationReceivedText = (taskTitle: string): string => `Новий відгук на завдання «${taskTitle}»`;

export const applicationReceivedPayload = (task: { id: string; title: string }): ApplicationReceivedPayload => ({
  taskId: task.id,
  taskTitle: task.title,
});

/** US-48 sc.1 [AC]: «Студент надіслав результат за завданням «[Назва]» на перевірку». The title replaces the placeholder. */
export const resultSubmittedText = (taskTitle: string): string => `Студент надіслав результат за завданням «${taskTitle}» на перевірку`;

export const resultSubmittedPayload = (task: { id: string; title: string }): ResultSubmittedPayload => ({
  taskId: task.id,
  taskTitle: task.title,
});

/** US-21 sc.1 [AC]: «Вас обрано виконавцем завдання [Назва]». The title replaces the placeholder. */
export const executorSelectedText = (taskTitle: string): string => `Вас обрано виконавцем завдання ${taskTitle}`;

export const executorSelectedPayload = (task: { id: string; title: string }): ExecutorSelectedPayload => ({
  taskId: task.id,
  taskTitle: task.title,
});

/** US-39 (A-15): the student's document was approved. A fixed text; the badge is already on the profile in the same transaction. */
export const VERIFICATION_APPROVED_TEXT = 'Вашу верифікацію підтверджено. На профілі є позначка «Верифікований студент»';

/** US-39 sc.2: the reason of the moderator is part of the text, so the student reads why. */
export const verificationRejectedText = (reason: string): string =>
  `Вашу верифікацію відхилено. Причина: ${asSentence(reason)} Ви можете завантажити новий документ`;

/** A moderator often ends the reason with a full stop; add one only when it is missing, so the text never shows «..». */
export const asSentence = (text: string): string => {
  const trimmed = text.trim();
  return /[.!?…]$/.test(trimmed) ? trimmed : `${trimmed}.`;
};

export const verificationRejectedPayload = (reason: string): VerificationRejectedPayload => ({ reason });

/** US-40, US-49 sc.1 [AC]: «Ваше завдання «Назва» опубліковано». */
export const taskPublishedText = (taskTitle: string): string => `Ваше завдання «${taskTitle}» опубліковано`;

export const taskPublishedPayload = (task: { id: string; title: string }): TaskPublishedPayload => ({ taskId: task.id, taskTitle: task.title });

/** US-40/S2, US-49 sc.2 [AC]: «Ваше завдання «Назва» відхилено. Причина: …». The reason of the moderator is in the text. */
export const taskRejectedText = (taskTitle: string, reason: string): string => `Ваше завдання «${taskTitle}» відхилено. Причина: ${reason}`;

export const taskRejectedPayload = (task: { id: string; title: string }, reason: string): TaskRejectedPayload => ({
  taskId: task.id,
  taskTitle: task.title,
  reason,
});

/** A new chat message: «Нове повідомлення в чаті завдання «[Назва]»». The text of the message is not in it. */
export const messageReceivedText = (taskTitle: string): string => `Нове повідомлення в чаті завдання «${taskTitle}»`;

export const messageReceivedPayload = (task: { id: string; title: string }, forCustomer: boolean): MessageReceivedPayload => ({
  taskId: task.id,
  taskTitle: task.title,
  forCustomer,
});

/** The stored payload as an object, or null if it is not valid JSON of the expected shape. */
export function parsePayload(payloadJson: string): unknown {
  try {
    return JSON.parse(payloadJson);
  } catch {
    return null;
  }
}

/** The text the student reads, built from the type and the payload. Other types get a neutral text until their stories are built. */
export function notificationText(type: string, payload: unknown): string {
  if (type === 'executor_selected') {
    const parsed = executorSelectedPayloadSchema.safeParse(payload);
    if (parsed.success) return executorSelectedText(parsed.data.taskTitle);
  }
  if (type === 'application_received') {
    const parsed = applicationReceivedPayloadSchema.safeParse(payload);
    if (parsed.success) return applicationReceivedText(parsed.data.taskTitle);
  }
  if (type === 'result_submitted') {
    const parsed = resultSubmittedPayloadSchema.safeParse(payload);
    if (parsed.success) return resultSubmittedText(parsed.data.taskTitle);
  }
  if (type === 'result_accepted') {
    return resultAcceptedPayloadSchema.safeParse(payload).success ? RESULT_ACCEPTED_TEXT : 'Нове сповіщення';
  }
  if (type === 'result_returned') {
    const parsed = resultReturnedPayloadSchema.safeParse(payload);
    if (parsed.success) return resultReturnedText(parsed.data.taskTitle);
  }
  if (type === 'verification_approved') {
    return verificationApprovedPayloadSchema.safeParse(payload).success ? VERIFICATION_APPROVED_TEXT : 'Нове сповіщення';
  }
  if (type === 'verification_rejected') {
    const parsed = verificationRejectedPayloadSchema.safeParse(payload);
    if (parsed.success) return verificationRejectedText(parsed.data.reason);
  }
  if (type === 'task_published') {
    const parsed = taskPublishedPayloadSchema.safeParse(payload);
    if (parsed.success) return taskPublishedText(parsed.data.taskTitle);
  }
  if (type === 'message_received') {
    const parsed = messageReceivedPayloadSchema.safeParse(payload);
    if (parsed.success) return messageReceivedText(parsed.data.taskTitle);
  }
  if (type === 'task_rejected') {
    const parsed = taskRejectedPayloadSchema.safeParse(payload);
    if (parsed.success) return taskRejectedText(parsed.data.taskTitle, parsed.data.reason);
  }
  return 'Нове сповіщення';
}

/**
 * US-21 sc.3. Every unread row first, then the read rows that are not already in the list. The two lists are read in
 * separate queries, so a notification marked read in between would be in both: it is kept once, in its unread place.
 */
export function mergeUnreadFirst<T extends { id: string }>(unread: T[], read: T[]): T[] {
  const seen = new Set(unread.map((row) => row.id));
  return [...unread, ...read.filter((row) => !seen.has(row.id))];
}
