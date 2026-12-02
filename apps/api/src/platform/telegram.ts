import { timingSafeEqual } from 'node:crypto';

/**
 * Telegram Bot API over plain `fetch` (no library). Used only by the verification module to hand a student
 * document to moderators and to receive their decision. This is a plain client, not a port (ADR-0002 keeps
 * three ports). It is switched on only when all three variables are set; otherwise nothing is sent.
 */
export interface TelegramConfig {
  token: string;
  chatId: string;
  webhookSecret: string;
}

export function telegramConfig(env: NodeJS.ProcessEnv = process.env): TelegramConfig | null {
  const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: chatId, TELEGRAM_WEBHOOK_SECRET: webhookSecret } = env;
  return token && chatId && webhookSecret ? { token, chatId, webhookSecret } : null;
}

/** Constant-time comparison of the `X-Telegram-Bot-Api-Secret-Token` header with the configured secret. */
export function secretMatches(header: string | undefined, secret: string): boolean {
  if (header === undefined) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Never put the token or the request URL into the error: it is logged. */
async function call(config: TelegramConfig, method: string, body: FormData | Record<string, unknown>): Promise<void> {
  const isForm = body instanceof FormData;
  const response = await fetch(`https://api.telegram.org/bot${config.token}/${method}`, {
    method: 'POST',
    headers: isForm ? undefined : { 'content-type': 'application/json' },
    body: isForm ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  const result = (await response.json().catch(() => null)) as { ok?: boolean; description?: string } | null;
  if (!response.ok || !result?.ok) {
    throw new Error(`Telegram ${method} failed: HTTP ${response.status} ${result?.description ?? ''}`.trim());
  }
}

/** callback_data is limited to 64 bytes: `verify:` and a 36-character id is 43, so only the id of the request fits (not the user id too). */
const decisionButtons = (requestId: string) => ({
  inline_keyboard: [
    [
      { text: '✅ Approve', callback_data: `verify:${requestId}` },
      { text: '❌ Reject', callback_data: `reject:${requestId}` },
    ],
  ],
});

/** Photos go through `sendPhoto`. A PDF cannot, so it goes through `sendDocument`. Both carry the two buttons. */
export function sendReviewRequest(
  config: TelegramConfig,
  doc: { bytes: Buffer; mime: string; fileName: string; caption: string; requestId: string },
): Promise<void> {
  const isImage = doc.mime.startsWith('image/');
  const form = new FormData();
  form.set('chat_id', config.chatId);
  form.set('caption', doc.caption);
  form.set('reply_markup', JSON.stringify(decisionButtons(doc.requestId)));
  form.set(isImage ? 'photo' : 'document', new Blob([new Uint8Array(doc.bytes)], { type: doc.mime }), doc.fileName);
  return call(config, isImage ? 'sendPhoto' : 'sendDocument', form);
}

/** Replaces the caption and removes the buttons, so the decision cannot be clicked twice. */
export const editCaption = (config: TelegramConfig, chatId: number, messageId: number, caption: string) =>
  call(config, 'editMessageCaption', { chat_id: chatId, message_id: messageId, caption, reply_markup: { inline_keyboard: [] } });

/** Stops the spinner on the button. `text` is shown to the moderator as a toast. */
export const answerCallback = (config: TelegramConfig, callbackQueryId: string, text: string) =>
  call(config, 'answerCallbackQuery', { callback_query_id: callbackQueryId, text });

/** Telegram limits: a caption of a photo is 1024 characters, a text message 4096. */
export const TELEGRAM_CAPTION_MAX = 1024;
export const TELEGRAM_TEXT_MAX = 4096;

/**
 * The buttons under a task post (api.md §4.8a). Each carries the id of the task and fits the 64 bytes of callback_data
 * (`task_reject_why:` plus a 36-character id is 52).
 */
const taskButtons = (taskId: string) => ({
  inline_keyboard: [
    [
      { text: '✅ Опублікувати', callback_data: `task_publish:${taskId}` },
      { text: '❌ Відхилити', callback_data: `task_reject:${taskId}` },
    ],
    [{ text: '✍️ Відхилити з причиною', callback_data: `task_reject_why:${taskId}` }],
  ],
});

/** A task for moderation: `sendPhoto` when the customer attached a photo, `sendMessage` (text only) otherwise. Both carry the buttons. */
export function sendTaskReview(
  config: TelegramConfig,
  post: { text: string; taskId: string; photo?: { bytes: Buffer; mime: string; fileName: string } },
): Promise<void> {
  if (!post.photo) {
    return call(config, 'sendMessage', { chat_id: config.chatId, text: post.text, reply_markup: taskButtons(post.taskId) });
  }
  const form = new FormData();
  form.set('chat_id', config.chatId);
  form.set('caption', post.text);
  form.set('reply_markup', JSON.stringify(taskButtons(post.taskId)));
  form.set('photo', new Blob([new Uint8Array(post.photo.bytes)], { type: post.photo.mime }), post.photo.fileName);
  return call(config, 'sendPhoto', form);
}

/** Replaces the text of a task post that has no photo and removes the buttons. */
export const editText = (config: TelegramConfig, chatId: number, messageId: number, text: string) =>
  call(config, 'editMessageText', { chat_id: chatId, message_id: messageId, text, reply_markup: { inline_keyboard: [] } });

/** Removes the buttons of a post, whatever its kind (photo or text), without touching its text. */
export const removeButtons = (config: TelegramConfig, chatId: number, messageId: number) =>
  call(config, 'editMessageReplyMarkup', { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: [] } });

/** A plain message to the group. `forceReply` makes Telegram open the reply box, so the next message answers the bot. */
export const sendMessage = (config: TelegramConfig, text: string, options: { replyTo?: number; forceReply?: boolean } = {}) =>
  call(config, 'sendMessage', {
    chat_id: config.chatId,
    text,
    ...(options.replyTo !== undefined ? { reply_parameters: { message_id: options.replyTo, allow_sending_without_reply: true } } : {}),
    ...(options.forceReply ? { reply_markup: { force_reply: true, selective: true } } : {}),
  });
