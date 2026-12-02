import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../helpers/app';
import { prisma, resetDb } from '../helpers/db';
import { createLoggedInUser } from '../helpers/factories';

/**
 * US-16 / US-40 through Telegram (api.md §4.8a, §4.14a): a new task goes to the moderators' group, and the buttons and the reply
 * of a moderator decide it with the same function as the web queue. The first decision wins (INV-24).
 */

const ORIGIN = 'http://localhost:5173';
const CHAT_ID = -1001234567890;
const SECRET = 'test-webhook-secret';
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200)]);

interface TelegramCall {
  method: string;
  body: FormData | Record<string, unknown>;
}
let calls: TelegramCall[];

function stubTelegram(failWith?: number) {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ method: String(url).split('/').pop()!, body: init.body as FormData | Record<string, unknown> });
      if (failWith) return new Response(JSON.stringify({ ok: false, description: 'Bad Request' }), { status: failWith });
      return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
    }),
  );
}
const jsonBody = (call: TelegramCall) => (typeof call.body === 'string' ? JSON.parse(call.body) : call.body) as Record<string, any>;
const callsTo = (method: string) => calls.filter((call) => call.method === method);

beforeEach(async () => {
  await resetDb();
  vi.stubEnv('TELEGRAM_BOT_TOKEN', '123:test-token');
  vi.stubEnv('TELEGRAM_CHAT_ID', String(CHAT_ID));
  vi.stubEnv('TELEGRAM_WEBHOOK_SECRET', SECRET);
  rmSync(resolve(process.cwd(), 'data/test-uploads'), { recursive: true, force: true });
  stubTelegram();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const taskBody = (extra: Record<string, unknown> = {}) => ({
  title: 'Логотип для кав’ярні',
  description: 'Потрібен простий логотип у двох кольорах.',
  priceKopecks: 40_000,
  deadlineAt: new Date(Date.now() + 7 * 24 * 3600_000).toISOString(),
  ...extra,
});
const createViaApi = (cookie: string, body: object) => api().post('/api/tasks').set('Cookie', cookie).set('Origin', ORIGIN).send(body);
const uploadPhoto = (cookie: string, bytes: Buffer = jpeg) =>
  api().post('/api/me/task-photo').set('Cookie', cookie).set('Origin', ORIGIN).attach('file', bytes, { filename: 'logo.jpg', contentType: 'image/jpeg' });

/** A customer and a new task, created through the API, so the Telegram post is sent as in production. Returns the post that was sent. */
async function newTask(withPhoto = false) {
  const customer = await createLoggedInUser('customer');
  const photoFileId = withPhoto ? (await uploadPhoto(customer.cookie)).body.photo.id : undefined;
  const res = await createViaApi(customer.cookie, taskBody(photoFileId ? { photoFileId } : {}));
  expect(res.status).toBe(201);
  return { customer, taskId: res.body.task.id as string };
}

const MESSAGE_ID = 77;
const click = (action: string, taskId: string, extra: { caption?: string; text?: string; chatId?: number; from?: object } = {}) => ({
  callback_query: {
    id: 'cbq-1',
    from: extra.from ?? { id: 42, username: 'mod_olena' },
    data: `${action}:${taskId}`,
    message: {
      message_id: MESSAGE_ID,
      chat: { id: extra.chatId ?? CHAT_ID },
      ...(extra.caption !== undefined ? { caption: extra.caption } : { text: extra.text ?? 'Модерація завдання\n«Логотип»' }),
    },
  },
});
const webhook = (body: object, secret: string | null = SECRET) => {
  const request = api().post('/api/webhooks/telegram');
  if (secret !== null) request.set('X-Telegram-Bot-Api-Secret-Token', secret);
  return request.send(body);
};
const taskRow = (id: string) => prisma.task.findUniqueOrThrow({ where: { id } });
const notificationsOf = (userId: string) => prisma.notification.findMany({ where: { userId }, orderBy: { id: 'asc' } });
const taskAudit = (taskId: string) => prisma.auditEvent.findMany({ where: { entity: 'task', entityId: taskId } });

describe('US-16 sc.1 (Telegram): a new task goes to the moderators group', () => {
  it('without a photo: a text message labelled «Модерація завдання» with the details and the three buttons', async () => {
    const { customer, taskId } = await newTask(false);

    expect(callsTo('sendPhoto')).toHaveLength(0);
    expect(callsTo('sendMessage')).toHaveLength(1);
    const body = jsonBody(callsTo('sendMessage')[0]!);
    expect(body.chat_id).toBe(String(CHAT_ID));
    expect(body.text).toContain('Модерація завдання');
    expect(body.text).toContain('Логотип для кав’ярні');
    expect(body.text).toContain('Потрібен простий логотип у двох кольорах.');
    expect(body.text).toContain('400.00 грн');
    expect(body.text).toContain(customer.user.id);
    expect(body.text).not.toContain(customer.user.email);
    const buttons = body.reply_markup.inline_keyboard.flat();
    expect(buttons.map((b: { callback_data: string }) => b.callback_data)).toEqual([`task_publish:${taskId}`, `task_reject:${taskId}`, `task_reject_why:${taskId}`]);
    for (const button of buttons) expect(Buffer.byteLength(button.callback_data)).toBeLessThanOrEqual(64);
  });

  it('with a photo: one sendPhoto with the same label in the caption, the photo and the buttons', async () => {
    const { taskId } = await newTask(true);

    expect(callsTo('sendMessage')).toHaveLength(0);
    expect(callsTo('sendPhoto')).toHaveLength(1);
    const form = callsTo('sendPhoto')[0]!.body as FormData;
    expect(form.get('photo')).toBeInstanceOf(Blob);
    expect(String(form.get('caption'))).toContain('Модерація завдання');
    expect(String(form.get('caption'))).toContain('Логотип для кав’ярні');
    const buttons = JSON.parse(String(form.get('reply_markup'))).inline_keyboard.flat();
    expect(buttons[0].callback_data).toBe(`task_publish:${taskId}`);
  });

  it('a long description is cut to fit the caption of a photo (1024 characters)', async () => {
    const customer = await createLoggedInUser('customer');
    const photo = (await uploadPhoto(customer.cookie)).body.photo.id;
    const res = await createViaApi(customer.cookie, taskBody({ photoFileId: photo, description: 'а'.repeat(4000) }));
    expect(res.status).toBe(201);
    expect(String((callsTo('sendPhoto')[0]!.body as FormData).get('caption')).length).toBeLessThanOrEqual(1024);
  });

  it('nothing is sent when Telegram is not configured, and the task is still created', async () => {
    vi.stubEnv('TELEGRAM_BOT_TOKEN', '');
    const customer = await createLoggedInUser('customer');
    const res = await createViaApi(customer.cookie, taskBody());
    expect(res.status).toBe(201);
    expect(calls).toHaveLength(0);
  });

  it('a Telegram outage does not fail the creation: the task stays pending_moderation', async () => {
    stubTelegram(500);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const customer = await createLoggedInUser('customer');
    const res = await createViaApi(customer.cookie, taskBody());
    expect(res.status).toBe(201);
    expect((await taskRow(res.body.task.id)).status).toBe('pending_moderation');
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain('test-token');
    consoleError.mockRestore();
  });
});

describe('US-40 sc.1 (Telegram): «Опублікувати»', () => {
  it('publishes the task, notifies the customer, and the audit event has no actor but names the Telegram moderator and the task', async () => {
    const { customer, taskId } = await newTask();

    const res = await webhook(click('task_publish', taskId));

    expect(res.status).toBe(200);
    const task = await taskRow(taskId);
    expect(task).toMatchObject({ status: 'published', commissionBp: 1000, commissionKopecks: 4000, netKopecks: 36_000 });
    expect(task.publishedAt).not.toBeNull();
    expect((await notificationsOf(customer.user.id)).map((n) => n.type)).toEqual(['task_published']);
    const [event] = await taskAudit(taskId);
    expect(event).toMatchObject({ action: 'task.published', actorId: null, entity: 'task', entityId: taskId });
    expect(JSON.parse(event!.dataJson)).toMatchObject({ via: 'telegram', moderator: '@mod_olena', telegramUserId: 42 });
    // The record leads to the customer's account through the task.
    expect(task.customerId).toBe(customer.user.id);
  });

  it('closes a text post: the text is edited, the buttons go away', async () => {
    const { taskId } = await newTask();
    await webhook(click('task_publish', taskId));

    const edit = jsonBody(callsTo('editMessageText')[0]!);
    expect(edit).toMatchObject({ chat_id: CHAT_ID, message_id: MESSAGE_ID, reply_markup: { inline_keyboard: [] } });
    expect(edit.text).toContain('✅ Опубліковано: @mod_olena');
    expect(callsTo('answerCallbackQuery')).toHaveLength(1);
  });

  it('closes a photo post: the caption is edited', async () => {
    const { taskId } = await newTask(true);
    await webhook(click('task_publish', taskId, { caption: 'Модерація завдання\n«Логотип»' }));

    expect(callsTo('editMessageCaption')).toHaveLength(1);
    expect(jsonBody(callsTo('editMessageCaption')[0]!).caption).toContain('✅ Опубліковано: @mod_olena');
  });
});

describe('US-40 sc.2 (Telegram): «Відхилити» saves a reason', () => {
  it('the default button saves «Відхилено модератором» and the customer is told that reason', async () => {
    const { customer, taskId } = await newTask();

    await webhook(click('task_reject', taskId));

    expect(await taskRow(taskId)).toMatchObject({ status: 'rejected', moderationReason: 'Відхилено модератором', publishedAt: null, commissionBp: null });
    const [note] = await notificationsOf(customer.user.id);
    expect(note!.type).toBe('task_rejected');
    expect(JSON.parse(note!.payloadJson)).toMatchObject({ taskId, reason: 'Відхилено модератором' });
    const [event] = await taskAudit(taskId);
    expect(event).toMatchObject({ action: 'task.rejected', actorId: null });
    expect(JSON.parse(event!.dataJson)).toMatchObject({ via: 'telegram', moderator: '@mod_olena', reason: 'Відхилено модератором' });
    expect(jsonBody(callsTo('editMessageText')[0]!).text).toContain('❌ Відхилено: @mod_olena');
  });

  it('«Відхилити з причиною» only asks for the reason: the task stays pending and the prompt is a force reply naming the task', async () => {
    const { taskId } = await newTask();
    calls.length = 0;

    await webhook(click('task_reject_why', taskId));

    expect((await taskRow(taskId)).status).toBe('pending_moderation');
    const prompt = jsonBody(callsTo('sendMessage')[0]!);
    expect(prompt.reply_markup).toMatchObject({ force_reply: true, selective: true });
    expect(prompt.text).toContain('Модерація завдання');
    expect(prompt.text.trim().endsWith(`#task ${taskId} ${MESSAGE_ID}`)).toBe(true);
  });

  const reply = (taskId: string, text: string | undefined, extra: { from?: object; isBot?: boolean; chatId?: number } = {}) => ({
    message: {
      message_id: 90,
      chat: { id: extra.chatId ?? CHAT_ID },
      from: extra.from ?? { id: 43, username: 'mod_ivan' },
      ...(text !== undefined ? { text } : {}),
      reply_to_message: { message_id: 88, from: { id: 1, is_bot: extra.isBot ?? true }, text: `Модерація завдання: причина відхилення\n#task ${taskId} ${MESSAGE_ID}` },
    },
  });

  it('the reply is saved as the reason, the customer reads it, and the buttons of the post are removed', async () => {
    const { customer, taskId } = await newTask();
    calls.length = 0;

    const res = await webhook(reply(taskId, '  Це домашнє завдання, а не замовлення  '));

    expect(res.status).toBe(200);
    expect(await taskRow(taskId)).toMatchObject({ status: 'rejected', moderationReason: 'Це домашнє завдання, а не замовлення' });
    const [note] = await notificationsOf(customer.user.id);
    expect(JSON.parse(note!.payloadJson)).toMatchObject({ reason: 'Це домашнє завдання, а не замовлення' });
    const [event] = await taskAudit(taskId);
    expect(event).toMatchObject({ actorId: null });
    expect(JSON.parse(event!.dataJson)).toMatchObject({ via: 'telegram', moderator: '@mod_ivan', telegramUserId: 43 });
    expect(jsonBody(callsTo('editMessageReplyMarkup')[0]!)).toMatchObject({ chat_id: CHAT_ID, message_id: MESSAGE_ID, reply_markup: { inline_keyboard: [] } });
    expect(jsonBody(callsTo('sendMessage')[0]!).text).toContain('Це домашнє завдання');
  });

  it('an empty, spaces-only or too long reply decides nothing and asks again', async () => {
    const { taskId } = await newTask();
    for (const text of [undefined, '   ', 'а'.repeat(501)]) {
      calls.length = 0;
      await webhook(reply(taskId, text));
      expect((await taskRow(taskId)).status).toBe('pending_moderation');
      expect(jsonBody(callsTo('sendMessage')[0]!).text).toContain('від 1 до 500');
    }
    expect(await notificationsOf((await taskRow(taskId)).customerId)).toHaveLength(0);
  });

  it('a reply to a message that is not the prompt of the bot, or from another chat, decides nothing', async () => {
    const { taskId } = await newTask();
    await webhook(reply(taskId, 'причина', { isBot: false }));
    await webhook(reply(taskId, 'причина', { chatId: -100999 }));
    await webhook({ message: { message_id: 5, chat: { id: CHAT_ID }, from: { id: 43 }, text: 'просто повідомлення' } });
    expect((await taskRow(taskId)).status).toBe('pending_moderation');
  });

  it('a reply for a task that was already decided says so and changes nothing', async () => {
    const { taskId } = await newTask();
    await webhook(click('task_publish', taskId));
    calls.length = 0;

    await webhook(reply(taskId, 'пізно'));

    expect(await taskRow(taskId)).toMatchObject({ status: 'published', moderationReason: null });
    expect(jsonBody(callsTo('sendMessage')[0]!).text).toContain('Вже вирішено');
  });

  it('the prompt is refused for a task that is no longer pending', async () => {
    const { taskId } = await newTask();
    await webhook(click('task_publish', taskId));
    calls.length = 0;

    await webhook(click('task_reject_why', taskId));

    expect(callsTo('sendMessage')).toHaveLength(0);
    expect(jsonBody(callsTo('answerCallbackQuery')[0]!).text).toBe('Вже вирішено');
  });
});

describe('INV-24 (Telegram): the first decision wins, on the web or in Telegram', () => {
  it('a Telegram click after a web decision changes nothing and the customer has one notification', async () => {
    const { customer, taskId } = await newTask();
    const moderator = await createLoggedInUser('moderator');
    const web = await api().post(`/api/mod/tasks/${taskId}/publish`).set('Cookie', moderator.cookie).set('Origin', ORIGIN);
    expect(web.status).toBe(200);
    calls.length = 0;

    await webhook(click('task_reject', taskId));

    expect(await taskRow(taskId)).toMatchObject({ status: 'published', moderationReason: null });
    expect(await notificationsOf(customer.user.id)).toHaveLength(1);
    expect(jsonBody(callsTo('answerCallbackQuery')[0]!).text).toBe('Вже вирішено');
    expect(callsTo('editMessageText')).toHaveLength(0);
  });

  it('a web decision after a Telegram one is 409 ALREADY_DECIDED', async () => {
    const { taskId } = await newTask();
    await webhook(click('task_publish', taskId));
    const moderator = await createLoggedInUser('moderator');

    const web = await api().post(`/api/mod/tasks/${taskId}/reject`).set('Cookie', moderator.cookie).set('Origin', ORIGIN).send({ reason: 'пізно' });

    expect(web.status).toBe(409);
    expect(web.body.error.code).toBe('ALREADY_DECIDED');
    expect((await taskRow(taskId)).status).toBe('published');
  });

  it('two moderators clicking at once give exactly one decision, one audit event and one notification', async () => {
    const { customer, taskId } = await newTask();

    await Promise.all([webhook(click('task_publish', taskId)), webhook(click('task_reject', taskId, { from: { id: 43, username: 'mod_ivan' } }))]);

    expect(await taskAudit(taskId)).toHaveLength(1);
    expect(await notificationsOf(customer.user.id)).toHaveLength(1);
    expect(['published', 'rejected']).toContain((await taskRow(taskId)).status);
  });

  it('a task the owner cancelled in between is not decided by a late click', async () => {
    const { customer, taskId } = await newTask();
    await api().delete(`/api/tasks/${taskId}`).set('Cookie', customer.cookie).set('Origin', ORIGIN);

    await webhook(click('task_publish', taskId));

    expect((await taskRow(taskId)).status).toBe('cancelled');
  });
});

describe('POST /api/webhooks/telegram: task buttons are authenticated like the others', () => {
  it('a wrong secret is 404 and changes nothing', async () => {
    const { taskId } = await newTask();
    expect((await webhook(click('task_publish', taskId), 'wrong')).status).toBe(404);
    expect((await taskRow(taskId)).status).toBe('pending_moderation');
  });

  it('a click from another chat is ignored', async () => {
    const { taskId } = await newTask();
    calls.length = 0;
    const res = await webhook(click('task_publish', taskId, { chatId: -100999 }));
    expect(res.status).toBe(200);
    expect((await taskRow(taskId)).status).toBe('pending_moderation');
    expect(calls).toHaveLength(0);
  });

  it('a task id that does not exist answers «Вже вирішено» with 200', async () => {
    const res = await webhook(click('task_publish', '00000000-0000-4000-8000-000000000000'));
    expect(res.status).toBe(200);
    expect(jsonBody(callsTo('answerCallbackQuery')[0]!).text).toBe('Вже вирішено');
  });

  it('a Telegram failure after the commit never undoes the decision and the answer stays 200', async () => {
    const { taskId } = await newTask();
    stubTelegram(500);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    const res = await webhook(click('task_publish', taskId));

    expect(res.status).toBe(200);
    expect((await taskRow(taskId)).status).toBe('published');
    consoleError.mockRestore();
  });
});

describe('the customer sees the saved reason on their task page (US-49, api.md §4.3d)', () => {
  const customerView = (cookie: string, taskId: string) => api().get(`/api/tasks/${taskId}/applications`).set('Cookie', cookie);

  it('a task waiting for a decision, and a published one, have moderationReason null', async () => {
    const { customer, taskId } = await newTask();
    expect((await customerView(customer.cookie, taskId)).body.task).toMatchObject({ status: 'pending_moderation', moderationReason: null });

    await webhook(click('task_publish', taskId));
    expect((await customerView(customer.cookie, taskId)).body.task).toMatchObject({ status: 'published', moderationReason: null });
  });

  it('the default Telegram rejection: the customer reads «Відхилено модератором»', async () => {
    const { customer, taskId } = await newTask();
    await webhook(click('task_reject', taskId));

    const res = await customerView(customer.cookie, taskId);

    expect(res.status).toBe(200);
    expect(res.body.task).toMatchObject({ status: 'rejected', moderationReason: 'Відхилено модератором' });
  });

  it('a custom reason typed in Telegram: the customer reads it exactly', async () => {
    const { customer, taskId } = await newTask();
    await webhook(click('task_reject_why', taskId));
    await webhook({
      message: {
        message_id: 90,
        chat: { id: CHAT_ID },
        from: { id: 43, username: 'mod_ivan' },
        text: '  Це домашнє завдання, а не замовлення  ',
        reply_to_message: { message_id: 88, from: { id: 1, is_bot: true }, text: `Модерація завдання: причина відхилення
#task ${taskId} ${MESSAGE_ID}` },
      },
    });

    const res = await customerView(customer.cookie, taskId);

    expect(res.body.task).toMatchObject({ status: 'rejected', moderationReason: 'Це домашнє завдання, а не замовлення' });
  });

  it('a rejection on the web: the customer reads the moderator’s text, the same field', async () => {
    const { customer, taskId } = await newTask();
    const moderator = await createLoggedInUser('moderator');
    await api().post(`/api/mod/tasks/${taskId}/reject`).set('Cookie', moderator.cookie).set('Origin', ORIGIN).send({ reason: 'Схоже на курсову роботу' });

    expect((await customerView(customer.cookie, taskId)).body.task).toMatchObject({ status: 'rejected', moderationReason: 'Схоже на курсову роботу' });
  });

  it('another customer still gets 404 and never the reason', async () => {
    const { taskId } = await newTask();
    await webhook(click('task_reject', taskId));
    const stranger = await createLoggedInUser('customer');

    const res = await customerView(stranger.cookie, taskId);

    expect(res.status).toBe(404);
    expect(JSON.stringify(res.body)).not.toContain('Відхилено модератором');
  });
});
