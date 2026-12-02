import { z } from 'zod';

const telegramUser = z.object({
  id: z.number(),
  username: z.string().optional(),
  first_name: z.string().optional(),
  is_bot: z.boolean().optional(),
});

/**
 * The part of a Telegram `Update` that `POST /api/webhooks/telegram` reads: inline-button clicks (`callback_query`) and,
 * for the custom rejection reason of a task (api.md §4.8a), a text message that replies to the bot's prompt (`message`).
 * Everything is optional at the top level, because the bot may also receive updates we ignore.
 */
export const telegramUpdateSchema = z.object({
  callback_query: z
    .object({
      id: z.string(),
      from: telegramUser,
      data: z.string().optional(),
      message: z
        .object({
          message_id: z.number(),
          chat: z.object({ id: z.number() }),
          caption: z.string().optional(),
          /** A text message (a task post without a photo) has `text`; a photo post has `caption`. */
          text: z.string().optional(),
        })
        .optional(),
    })
    .optional(),
  // Lenient on purpose: a message of an unexpected shape is ignored with 200, never 400, so Telegram does not retry it.
  message: z
    .object({
      message_id: z.number().optional(),
      chat: z.object({ id: z.number() }).optional(),
      from: telegramUser.optional(),
      text: z.string().optional(),
      reply_to_message: z.object({ message_id: z.number(), from: telegramUser.optional(), text: z.string().optional() }).optional(),
    })
    .optional(),
});
export type TelegramUpdate = z.infer<typeof telegramUpdateSchema>;
