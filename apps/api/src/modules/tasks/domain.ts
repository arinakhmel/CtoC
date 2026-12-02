import type { CreateTaskInput, FileKind } from '@ctoc/shared';

/**
 * US-16. The row of a new task. The status is fixed here and nowhere else (INV-05): a client cannot publish
 * directly (US-40/S3). No executor, no commission snapshot (taken at publication, INV-08).
 */
export const newTaskData = (input: CreateTaskInput, customerId: string) => ({
  customerId,
  title: input.title,
  description: input.description,
  priceKopecks: input.priceKopecks,
  deadlineAt: new Date(input.deadlineAt),
  status: 'pending_moderation' as const,
  photoFileId: input.photoFileId ?? null,
});

/** The photo of a task is a JPG or PNG, recognised by its first bytes, not by the name or the browser's claim (api.md §4.4a, ADR-0004). */
export function detectPhotoMime(bytes: Buffer): 'image/jpeg' | 'image/png' | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  return null;
}

/** `File.kind` of a task photo. Typed with `FileKind`, so a renamed kind fails to compile. */
export const TASK_PHOTO: FileKind = 'task_photo';

/** The reason saved when a Telegram moderator rejects a task with the button that has no text field (api.md §4.8a). */
export const TELEGRAM_TASK_REJECT_REASON = 'Відхилено модератором';

/** callback_data of the task post: the action and the id of the task (api.md §4.8a). Anything else is not ours. */
export type TaskAction = 'task_publish' | 'task_reject' | 'task_reject_why';
export function parseTaskAction(data: string | undefined): { action: TaskAction; taskId: string } | null {
  const match = /^(task_publish|task_reject|task_reject_why):([0-9a-fA-F-]{36})$/.exec(data ?? '');
  return match ? { action: match[1] as TaskAction, taskId: match[2]! } : null;
}

/** The last line of the bot's reason prompt names the task and the post to close, so a reply needs no stored state. */
export const reasonPromptMarker = (taskId: string, postMessageId: number) => `#task ${taskId} ${postMessageId}`;
export function parseReasonPrompt(text: string | undefined): { taskId: string; postMessageId: number } | null {
  const match = /#task ([0-9a-fA-F-]{36}) (\d+)\s*$/.exec(text ?? '');
  return match ? { taskId: match[1]!, postMessageId: Number(match[2]) } : null;
}

/** domain-model.md §3.1 (A-08): the owner may cancel a task only before an executor is chosen, from these states. */
export const CANCELLABLE_BY_OWNER = ['pending_moderation', 'published'] as const;
export const CANCELLED = 'cancelled' as const;

/** Why the owner's delete did not change anything: an executor exists (INV-13, US-22 sc.2), or the state does not allow it. */
export const deleteRefusal = (task: { executorId: string | null }): 'TASK_HAS_EXECUTOR' | 'INVALID_TRANSITION' =>
  task.executorId !== null ? 'TASK_HAS_EXECUTOR' : 'INVALID_TRANSITION';

/**
 * domain-model.md INV-22, A-20. The chat of a task: open from assignment until the task is `done` or `cancelled`
 * (read-only after that), and not open before an executor is chosen.
 */
export const CHAT_OPEN_STATUSES = ['in_progress', 'in_review', 'revision'] as const;
export type ChatState = 'open' | 'readonly' | 'notopen';
export function chatStateOf(status: string): ChatState {
  if ((CHAT_OPEN_STATUSES as readonly string[]).includes(status)) return 'open';
  return status === 'done' || status === 'cancelled' ? 'readonly' : 'notopen';
}

/** domain-model.md §3.1 (US-25): selecting the executor moves a published task to `in_progress`. It is the only way in. */
export const ASSIGNABLE_STATUS = 'published' as const;
export const IN_PROGRESS = 'in_progress' as const;

/** Why the select did not change the task: an executor is already chosen (US-25 sc.2), or the task is not open (not published, or past its deadline). */
export const assignRefusal = (task: { executorId: string | null }): 'TASK_ALREADY_ASSIGNED' | 'TASK_NOT_OPEN' =>
  task.executorId !== null ? 'TASK_ALREADY_ASSIGNED' : 'TASK_NOT_OPEN';

/**
 * US-27 (INV-16). Which states accept result files is `RESULT_EDITABLE_STATUSES` in `@ctoc/shared`.
 * Why a result change was refused for a task in another state: under review it is locked (US-29 sc.3), anywhere else the
 * transition is not allowed.
 */
export const resultRefusal = (status: string): 'RESULT_LOCKED' | 'INVALID_TRANSITION' =>
  status === 'in_review' ? 'RESULT_LOCKED' : 'INVALID_TRANSITION';

/** US-28 (domain-model.md §3.1): submitting the result moves a task from `in_progress`, or `revision`, to `in_review`. Only way in. */
export const IN_REVIEW = 'in_review' as const;

/**
 * US-28 sc.3 (INV-15). Why a submit changed nothing: the task is already under review, or it is in a state that has no result
 * to submit (`done`, `cancelled`, not assigned yet).
 */
export const submitRefusal = (status: string): 'ALREADY_IN_REVIEW' | 'INVALID_TRANSITION' =>
  status === 'in_review' ? 'ALREADY_IN_REVIEW' : 'INVALID_TRANSITION';

/** US-31 (domain-model.md §3.1, INV-18): the owner's accept moves a task from `in_review` to `done`. Final. Only way in. */
export const ACCEPTABLE_STATUS = 'in_review' as const;
export const DONE = 'done' as const;

/**
 * US-31 sc.3 (INV-18). Why an accept changed nothing: the deal is already closed (409 TASK_ALREADY_DONE), or the task has no result
 * under review (409 TASK_NOT_IN_REVIEW: in progress, in revision, not assigned, cancelled).
 */
export const acceptRefusal = (status: string): 'TASK_ALREADY_DONE' | 'TASK_NOT_IN_REVIEW' =>
  status === DONE ? 'TASK_ALREADY_DONE' : 'TASK_NOT_IN_REVIEW';

/** US-32 (domain-model.md §3.1, INV-17): the owner's return moves a task from `in_review` to `revision`. Only way in. */
export const REVISION = 'revision' as const;

/**
 * US-32 sc.2 (INV-17). Why a return changed nothing: the deal is already closed (409 TASK_ALREADY_DONE, `done` is final), or the
 * task has no result under review (409 TASK_NOT_IN_REVIEW: in progress, already in revision, not assigned, cancelled). The same
 * two answers as an accept that finds nothing to accept.
 */
export const returnRefusal = (status: string): 'TASK_ALREADY_DONE' | 'TASK_NOT_IN_REVIEW' =>
  status === DONE ? 'TASK_ALREADY_DONE' : 'TASK_NOT_IN_REVIEW';

/**
 * US-40 (domain-model.md §3.1, INV-24). The moderator decides only on a task still waiting: `pending_moderation` → `published` or
 * `rejected`. The first decision wins. `published` → `rejected` (G-17) is not built in the MVP (OQ-43 c).
 */
export const MODERATABLE_STATUS = 'pending_moderation' as const;
export const PUBLISHED = 'published' as const;
export const REJECTED = 'rejected' as const;
