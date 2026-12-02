import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMailer, setMailer, type Email, type Mailer } from '../../src/platform/ports/mailer';
import { api } from '../helpers/app';
import { prisma, resetDb } from '../helpers/db';
import { createLoggedInUser, createTask } from '../helpers/factories';

/**
 * US-47, US-48, US-49 by email (api.md §4.3b, OQ-51). The owner of a task gets one email per successful event, sent after the commit,
 * next to the in-app notification that stays. A refused or duplicate action sends none, and a delivery error changes nothing.
 * The Mailer is a recording test double: no network.
 */

const APP_URL = 'https://ctoc.example.app';
/** The browser origin is checked against APP_URL (api.md CSRF rule), so requests carry the configured one. */
const ORIGIN = APP_URL;
let sent: Email[];
let previousMailer: Mailer;

beforeEach(async () => {
  await resetDb();
  vi.stubEnv('APP_URL', `${APP_URL}/`); // a trailing slash must not give a double slash in the links
  sent = [];
  previousMailer = getMailer();
  setMailer({ send: async (email) => void sent.push(email) });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  setMailer(previousMailer);
});

const failingMailer = () => {
  const attempts: Email[] = [];
  setMailer({
    send: async (email) => {
      attempts.push(email);
      throw new Error('Brevo send failed: HTTP 500');
    },
  });
  return attempts;
};
const silence = () => vi.spyOn(console, 'error').mockImplementation(() => {});
const notificationsOf = (userId: string, type: string) => prisma.notification.findMany({ where: { userId, type } });
const mailsTo = (address: string) => sent.filter((email) => email.to === address);

describe('US-47: a new application emails the task owner', () => {
  async function setup() {
    const owner = await createLoggedInUser('customer');
    const student = await createLoggedInUser('student', { studentVerifiedAt: new Date() });
    const task = await createTask(owner.user.id, { title: 'Парсер сайту', publishedAt: new Date() });
    return { owner, student, task };
  }
  const apply = (taskId: string, cookie: string) => api().post(`/api/tasks/${taskId}/applications`).set('Cookie', cookie).set('Origin', ORIGIN).send({});

  it('US-47 sc.1 one Ukrainian email to the owner, with the task title and a link to the candidate list; the in-app notification stays', async () => {
    const { owner, student, task } = await setup();

    const res = await apply(task.id, student.cookie);

    expect(res.status).toBe(201);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: owner.user.email, subject: 'Новий відгук на завдання «Парсер сайту»', link: `${APP_URL}/c/tasks/${task.id}` });
    expect(sent[0]!.text).toContain('«Парсер сайту»');
    expect(sent[0]!.text).toContain(`Переглянути кандидатів: ${APP_URL}/c/tasks/${task.id}`);
    expect(mailsTo(student.user.email)).toHaveLength(0);
    expect(await notificationsOf(owner.user.id, 'application_received')).toHaveLength(1);
  });

  it('US-47 sc.2 a duplicate application is 409 and sends no second email and no second notification', async () => {
    const { owner, student, task } = await setup();
    await apply(task.id, student.cookie);

    const again = await apply(task.id, student.cookie);

    expect(again.status).toBe(409);
    expect(sent).toHaveLength(1);
    expect(await notificationsOf(owner.user.id, 'application_received')).toHaveLength(1);
  });

  it('a task that is not open (404) and an unverified student (403) send nothing', async () => {
    const { owner, student } = await setup();
    const pending = await createTask(owner.user.id, { status: 'pending_moderation' });
    const unverified = await createLoggedInUser('student');
    const open = await createTask(owner.user.id, { publishedAt: new Date() });

    expect((await apply(pending.id, student.cookie)).status).toBe(404);
    expect((await apply(open.id, unverified.cookie)).status).toBe(403);
    expect(sent).toHaveLength(0);
  });

  it('two applications of two students give two emails, one each', async () => {
    const { owner, student, task } = await setup();
    const other = await createLoggedInUser('student', { studentVerifiedAt: new Date() });

    await Promise.all([apply(task.id, student.cookie), apply(task.id, other.cookie)]);

    expect(mailsTo(owner.user.email)).toHaveLength(2);
  });

  it('a delivery error leaves the application and the in-app notification, and the answer is still 201', async () => {
    const { owner, student, task } = await setup();
    const attempts = failingMailer();
    const log = silence();

    const res = await apply(task.id, student.cookie);

    expect(res.status).toBe(201);
    expect(attempts).toHaveLength(1);
    expect(await prisma.application.count({ where: { taskId: task.id } })).toBe(1);
    expect(await notificationsOf(owner.user.id, 'application_received')).toHaveLength(1);
    expect(JSON.stringify(log.mock.calls)).not.toContain(owner.user.email);
  });
});

describe('US-48: a submitted result emails the task owner, for every version', () => {
  async function setup() {
    const owner = await createLoggedInUser('customer');
    const student = await createLoggedInUser('student', { studentVerifiedAt: new Date() });
    const task = await createTask(owner.user.id, { title: 'Парсер сайту', status: 'in_progress', executorId: student.user.id, publishedAt: new Date(), assignedAt: new Date() });
    return { owner, student, task };
  }
  async function addVersion(taskId: string, ownerId: string, version: number, files = 1) {
    const row = await prisma.resultVersion.create({ data: { taskId, version, status: 'draft' } });
    for (let i = 0; i < files; i += 1) {
      const file = await prisma.file.create({ data: { ownerId, kind: 'result', storageKey: randomUUID(), originalName: `f${i}.pdf`, mime: 'application/pdf', sizeBytes: 10, sha256: 'h' } });
      await prisma.resultFile.create({ data: { resultVersionId: row.id, fileId: file.id } });
    }
    return row;
  }
  const submit = (taskId: string, cookie: string) => api().post(`/api/tasks/${taskId}/result/submit`).set('Cookie', cookie).set('Origin', ORIGIN);

  it('US-48 sc.1 one Ukrainian email with the title and a link to the task page; the in-app notification stays', async () => {
    const { owner, student, task } = await setup();
    await addVersion(task.id, student.user.id, 1);

    const res = await submit(task.id, student.cookie);

    expect(res.status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: owner.user.email, subject: 'Студент надіслав результат за завданням «Парсер сайту» на перевірку', link: `${APP_URL}/c/tasks/${task.id}` });
    expect(sent[0]!.text).toContain(`${APP_URL}/c/tasks/${task.id}`);
    expect(await notificationsOf(owner.user.id, 'result_submitted')).toHaveLength(1);
  });

  it('US-48 sc.2 no files: 409 NO_RESULT_FILES and no email, no notification, the task unchanged', async () => {
    const { owner, student, task } = await setup();
    await addVersion(task.id, student.user.id, 1, 0);

    const res = await submit(task.id, student.cookie);

    expect([res.status, res.body.error.code]).toEqual([409, 'NO_RESULT_FILES']);
    expect(sent).toHaveLength(0);
    expect(await notificationsOf(owner.user.id, 'result_submitted')).toHaveLength(0);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('in_progress');
  });

  it('a second click while the task is in review (409 ALREADY_IN_REVIEW) sends no second email', async () => {
    const { student, task } = await setup();
    await addVersion(task.id, student.user.id, 1);
    await submit(task.id, student.cookie);

    const again = await submit(task.id, student.cookie);

    expect([again.status, again.body.error.code]).toEqual([409, 'ALREADY_IN_REVIEW']);
    expect(sent).toHaveLength(1);
  });

  it('US-48 sc.3 a new version after a revision gives a new email', async () => {
    const { owner, student, task } = await setup();
    await addVersion(task.id, student.user.id, 1);
    await submit(task.id, student.cookie);
    await api().post(`/api/tasks/${task.id}/return`).set('Cookie', owner.cookie).set('Origin', ORIGIN).send({ comment: 'Додайте висновки' });
    await addVersion(task.id, student.user.id, 2);

    const res = await submit(task.id, student.cookie);

    expect(res.status).toBe(200);
    expect(mailsTo(owner.user.email).map((email) => email.subject)).toEqual([
      'Студент надіслав результат за завданням «Парсер сайту» на перевірку',
      'Студент надіслав результат за завданням «Парсер сайту» на перевірку',
    ]);
    expect(await notificationsOf(owner.user.id, 'result_submitted')).toHaveLength(2);
  });

  it('someone who is not the executor (403) sends nothing', async () => {
    const { task } = await setup();
    const stranger = await createLoggedInUser('student', { studentVerifiedAt: new Date() });

    expect((await submit(task.id, stranger.cookie)).status).toBe(403);
    expect(sent).toHaveLength(0);
  });

  it('a delivery error leaves the submitted result and the notification, and the answer is still 200', async () => {
    const { owner, student, task } = await setup();
    await addVersion(task.id, student.user.id, 1);
    const attempts = failingMailer();
    silence();

    const res = await submit(task.id, student.cookie);

    expect(res.status).toBe(200);
    expect(attempts).toHaveLength(1);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('in_review');
    expect(await notificationsOf(owner.user.id, 'result_submitted')).toHaveLength(1);
  });
});

describe('US-49: the moderation result emails the task owner', () => {
  async function setup(title = 'Парсер сайту') {
    const owner = await createLoggedInUser('customer');
    const moderator = await createLoggedInUser('moderator');
    const task = await createTask(owner.user.id, { title, status: 'pending_moderation' });
    return { owner, moderator, task };
  }
  const publish = (taskId: string, cookie: string) => api().post(`/api/mod/tasks/${taskId}/publish`).set('Cookie', cookie).set('Origin', ORIGIN);
  const reject = (taskId: string, cookie: string, body: object) => api().post(`/api/mod/tasks/${taskId}/reject`).set('Cookie', cookie).set('Origin', ORIGIN).send(body);

  it('US-49 sc.1 publish: one Ukrainian email with the title and the link; the in-app notification stays', async () => {
    const { owner, moderator, task } = await setup();

    const res = await publish(task.id, moderator.cookie);

    expect(res.status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: owner.user.email, subject: 'Ваше завдання «Парсер сайту» опубліковано', link: `${APP_URL}/c/tasks/${task.id}` });
    expect(sent[0]!.text).toContain('Ваше завдання «Парсер сайту» опубліковано');
    expect(sent[0]!.text).toContain(`${APP_URL}/c/tasks/${task.id}`);
    expect(await notificationsOf(owner.user.id, 'task_published')).toHaveLength(1);
  });

  it('US-49 sc.2 reject: the email carries the exact saved reason, the same as the row and the in-app notification', async () => {
    const { owner, moderator, task } = await setup();
    const reason = 'Це лабораторна з курсу «Бази даних»: домашні завдання заборонені.';

    const res = await reject(task.id, moderator.cookie, { reason: `  ${reason}  ` });

    expect(res.status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: owner.user.email, subject: 'Ваше завдання «Парсер сайту» відхилено' });
    expect(sent[0]!.text).toContain(`Ваше завдання «Парсер сайту» відхилено. Причина: ${reason}`);
    expect(sent[0]!.text).toContain(`${APP_URL}/c/tasks/${task.id}`);
    const saved = (await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).moderationReason;
    expect(saved).toBe(reason);
    expect(sent[0]!.text).toContain(`Причина: ${saved}`);
    const [note] = await notificationsOf(owner.user.id, 'task_rejected');
    expect(JSON.parse(note!.payloadJson)).toMatchObject({ reason });
  });

  it('US-49 sc.3 a rejection without a reason is 400 REASON_REQUIRED: no email, no notification, the status unchanged', async () => {
    const { owner, moderator, task } = await setup();

    for (const body of [{}, { reason: '   ' }]) {
      const res = await reject(task.id, moderator.cookie, body);
      expect([res.status, res.body.error.code]).toEqual([400, 'REASON_REQUIRED']);
    }

    expect(sent).toHaveLength(0);
    expect(await notificationsOf(owner.user.id, 'task_rejected')).toHaveLength(0);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('pending_moderation');
  });

  it('a second decision on the same task is 409 ALREADY_DECIDED and sends no second email', async () => {
    const { moderator, task } = await setup();
    await publish(task.id, moderator.cookie);

    const again = await reject(task.id, moderator.cookie, { reason: 'пізно' });
    const twice = await publish(task.id, moderator.cookie);

    expect(again.status).toBe(409);
    expect(twice.status).toBe(409);
    expect(sent).toHaveLength(1);
  });

  it('two moderators deciding at once give exactly one email', async () => {
    const { owner, moderator, task } = await setup();
    const other = await createLoggedInUser('moderator');

    await Promise.all([publish(task.id, moderator.cookie), reject(task.id, other.cookie, { reason: 'інша причина' })]);

    expect(mailsTo(owner.user.email)).toHaveLength(1);
    expect(await prisma.notification.count({ where: { userId: owner.user.id } })).toBe(1);
  });

  it('a task the owner cancelled meanwhile, a student and an unknown task send nothing', async () => {
    const { owner, task } = await setup();
    const student = await createLoggedInUser('student');
    await prisma.task.update({ where: { id: task.id }, data: { status: 'cancelled' } });
    const moderator = await createLoggedInUser('moderator');

    expect((await publish(task.id, moderator.cookie)).status).toBe(409);
    expect((await publish(task.id, student.cookie)).status).toBe(403);
    expect((await publish(randomUUID(), moderator.cookie)).status).toBe(404);
    expect(sent).toHaveLength(0);
    expect(await notificationsOf(owner.user.id, 'task_published')).toHaveLength(0);
  });

  it('a publish that rolls back (a broken commission setting, 500) sends no email', async () => {
    const { moderator, task } = await setup();
    await prisma.setting.create({ data: { key: 'commission_bp', value: 9_999 } });
    silence();

    const res = await publish(task.id, moderator.cookie);

    expect(res.status).toBe(500);
    expect(sent).toHaveLength(0);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('pending_moderation');
  });

  it('a delivery error leaves the decision and the in-app notification, and the answer is still 200', async () => {
    const { owner, moderator, task } = await setup();
    const attempts = failingMailer();
    silence();

    const published = await publish(task.id, moderator.cookie);

    expect(published.status).toBe(200);
    expect(attempts).toHaveLength(1);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('published');
    expect(await notificationsOf(owner.user.id, 'task_published')).toHaveLength(1);

    const second = await createTask(owner.user.id, { status: 'pending_moderation' });
    const rejected = await reject(second.id, moderator.cookie, { reason: 'Причина' });
    expect(rejected.status).toBe(200);
    expect(await notificationsOf(owner.user.id, 'task_rejected')).toHaveLength(1);
  });

  it('a title with a line break gives a one-line subject', async () => {
    const { moderator, task } = await setup('Парсер\nсайту');

    await publish(task.id, moderator.cookie);

    expect(sent[0]!.subject).toBe('Ваше завдання «Парсер сайту» опубліковано');
  });
});

describe('the application link follows APP_URL', () => {
  it('without APP_URL the local default is used', async () => {
    vi.stubEnv('APP_URL', '');
    delete process.env.APP_URL;
    const owner = await createLoggedInUser('customer');
    const moderator = await createLoggedInUser('moderator');
    const task = await createTask(owner.user.id, { status: 'pending_moderation' });

    await api().post(`/api/mod/tasks/${task.id}/publish`).set('Cookie', moderator.cookie).set('Origin', 'http://localhost:5173');

    expect(sent[0]!.link).toBe(`http://localhost:5173/c/tasks/${task.id}`);
  });
});
