import { moderationRejectSchema, type TelegramUpdate } from '@ctoc/shared';
import { ApiError } from '../../errors';
import {
  answerCallback,
  editCaption,
  editText,
  removeButtons,
  sendMessage,
  TELEGRAM_CAPTION_MAX,
  TELEGRAM_TEXT_MAX,
  telegramConfig,
  type TelegramConfig,
} from '../../platform/telegram';
import { parseReasonPrompt, parseTaskAction, reasonPromptMarker, TELEGRAM_TASK_REJECT_REASON } from './domain';
import { findTaskAwaitingModeration, publishTask, rejectTask } from './service';
import { TASK_POST_LABEL } from './telegram-post';

type From = { id: number; username?: string | undefined; first_name?: string | undefined };
type ClickMessage = NonNullable<NonNullable<TelegramUpdate['callback_query']>['message']>;

const moderatorName = (from: From) => (from.username ? `@${from.username}` : (from.first_name ?? `id ${from.id}`));
/** Telegram moderators have no account: the audit event keeps who decided instead of an actor id (api.md §4.8a). */
const auditOf = (from: From) => ({ via: 'telegram', moderator: moderatorName(from), telegramUserId: from.id });
const logFailure = (what: string) => (error: unknown) => console.error(`Telegram ${what} failed`, error instanceof Error ? error.message : error);

/** The post with a status line under it, the old text shortened when it would not fit. */
function withStatus(original: string, status: string, max: number): string {
  const tail = `\n\n${status}`;
  const room = max - tail.length;
  return `${original.length <= room ? original : `${original.slice(0, Math.max(0, room - 1))}…`}${tail}`;
}

/** Runs a decision. ALREADY_DECIDED and NOT_FOUND mean somebody else decided first (INV-24); anything else is logged, and the webhook still answers 200. */
async function decide(run: () => Promise<unknown>): Promise<'done' | 'already' | 'failed'> {
  try {
    await run();
    return 'done';
  } catch (error) {
    if (error instanceof ApiError && (error.code === 'ALREADY_DECIDED' || error.code === 'NOT_FOUND')) return 'already';
    logFailure('task decision')(error);
    return 'failed';
  }
}

/**
 * api.md §4.8a. Task moderation in Telegram, next to the verification of student documents. Returns true when the update was
 * about a task (a task button, or the reply to the bot's reason prompt), so the verification handler leaves it alone.
 * It reuses `publishTask` and `rejectTask` of the web queue: the same conditional update, so the first decision wins, and the customer
 * gets the same notification. The webhook is already authenticated; a click from another chat is ignored.
 */
export async function handleTaskTelegramUpdate(update: TelegramUpdate): Promise<boolean> {
  const config = telegramConfig();
  if (!config) return false;
  if (update.callback_query) return handleClick(config, update.callback_query);
  if (update.message) return handleReply(config, update.message);
  return false;
}

async function handleClick(config: TelegramConfig, click: NonNullable<TelegramUpdate['callback_query']>): Promise<boolean> {
  const parsed = parseTaskAction(click.data);
  if (!parsed) return false;
  const message = click.message;
  if (!message || String(message.chat.id) !== config.chatId) return true; // not our group
  const toast = (text: string) => answerCallback(config, click.id, text).catch(logFailure('answerCallbackQuery'));
  const { action, taskId } = parsed;

  if (action === 'task_reject_why') {
    const task = await findTaskAwaitingModeration(taskId);
    if (!task) {
      await toast('Вже вирішено');
      return true;
    }
    const prompt = [
      `${TASK_POST_LABEL}: причина відхилення`,
      `«${task.title}»`,
      'Напишіть причину (до 500 символів) відповіддю на це повідомлення.',
      reasonPromptMarker(taskId, message.message_id),
    ].join('\n');
    await sendMessage(config, prompt, { replyTo: message.message_id, forceReply: true }).catch(logFailure('sendMessage'));
    await toast('Напишіть причину у відповідь');
    return true;
  }

  const publish = action === 'task_publish';
  const outcome = await decide(() =>
    publish ? publishTask(null, taskId, auditOf(click.from)) : rejectTask(null, taskId, TELEGRAM_TASK_REJECT_REASON, auditOf(click.from)),
  );
  if (outcome !== 'done') {
    await toast(outcome === 'already' ? 'Вже вирішено' : 'Помилка. Вирішіть у веб-черзі');
    return true;
  }
  const who = moderatorName(click.from);
  await closePost(config, message, publish ? `✅ Опубліковано: ${who}` : `❌ Відхилено: ${who}\nПричина: ${TELEGRAM_TASK_REJECT_REASON}`);
  await toast(publish ? 'Опубліковано' : 'Відхилено');
  return true;
}

/** Edits the post under the click: the caption of a photo post or the text of a text post, and the buttons go away. */
async function closePost(config: TelegramConfig, message: ClickMessage, status: string): Promise<void> {
  if (message.caption !== undefined) {
    await editCaption(config, message.chat.id, message.message_id, withStatus(message.caption, status, TELEGRAM_CAPTION_MAX)).catch(logFailure('editMessageCaption'));
  } else {
    await editText(config, message.chat.id, message.message_id, withStatus(message.text ?? TASK_POST_LABEL, status, TELEGRAM_TEXT_MAX)).catch(logFailure('editMessageText'));
  }
}

/** The moderator's custom reason: a reply to the prompt of the bot, which names the task in its last line. */
async function handleReply(config: TelegramConfig, message: NonNullable<TelegramUpdate['message']>): Promise<boolean> {
  const prompt = parseReasonPrompt(message.reply_to_message?.text);
  if (!prompt || message.reply_to_message?.from?.is_bot !== true) return false;
  const { from, chat, message_id: messageId } = message;
  if (!chat || messageId === undefined || String(chat.id) !== config.chatId || !from) return true;
  const say = (text: string) => sendMessage(config, text, { replyTo: messageId }).catch(logFailure('sendMessage'));

  const reason = moderationRejectSchema.safeParse({ reason: message.text ?? '' });
  if (!reason.success) {
    await say('Причина має бути від 1 до 500 символів. Напишіть її ще раз відповіддю на повідомлення бота.');
    return true;
  }
  const outcome = await decide(() => rejectTask(null, prompt.taskId, reason.data.reason, auditOf(from)));
  if (outcome !== 'done') {
    await say(outcome === 'already' ? 'Вже вирішено.' : 'Помилка. Вирішіть у веб-черзі.');
    return true;
  }
  await removeButtons(config, chat.id, prompt.postMessageId).catch(logFailure('editMessageReplyMarkup'));
  await say(`❌ Відхилено: ${moderatorName(from)}\nПричина: ${reason.data.reason}`);
  return true;
}
