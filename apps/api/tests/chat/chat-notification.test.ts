import { beforeEach, describe, expect, it } from 'vitest';
import { hashSessionId } from '../../src/modules/identity/domain';
import { api } from '../helpers/app';
import { prisma, resetDb } from '../helpers/db';
import { createTask } from '../helpers/factories';

const ORIGIN = 'http://localhost:5173';
let counter = 0;
async function loginAs(role: 'student' | 'customer') {
  counter += 1;
  const user = await prisma.user.create({
    data: {
      email: `chatn${counter}@${role === 'student' ? 'university.edu.ua' : 'company.com'}`,
      passwordHash: 'x',
      displayName: 'Користувач',
      role,
      emailConfirmedAt: new Date(),
      studentVerifiedAt: role === 'student' ? new Date() : null,
    },
  });
  const sid = `chatn-session-${counter}`;
  await prisma.session.create({ data: { id: hashSessionId(sid), userId: user.id, expiresAt: new Date(Date.now() + 3600_000) } });
  return { user, cookie: `sid=${sid}` };
}
const post = (taskId: string, body: unknown, cookie: string) =>
  api().post(`/api/tasks/${taskId}/messages`).set('Cookie', cookie).set('Origin', ORIGIN).send(body as object);
const notificationsOf = (userId: string) => prisma.notification.findMany({ where: { userId, type: 'message_received' } });

let customer: Awaited<ReturnType<typeof loginAs>>;
let student: Awaited<ReturnType<typeof loginAs>>;
beforeEach(async () => {
  await resetDb();
  customer = await loginAs('customer');
  student = await loginAs('student');
});
const activeTask = () =>
  createTask(customer.user.id, { title: 'Логотип', status: 'in_progress', executorId: student.user.id, publishedAt: new Date(), assignedAt: new Date() });

describe('Chat message notification', () => {
  it('a message from the student notifies the customer only, without the text of the message', async () => {
    const task = await activeTask();
    expect((await post(task.id, { body: 'Секретний текст' }, student.cookie)).status).toBe(201);

    const rows = await notificationsOf(customer.user.id);
    expect(rows).toHaveLength(1);
    expect(JSON.parse(rows[0]!.payloadJson)).toEqual({ taskId: task.id, taskTitle: 'Логотип', forCustomer: true });
    expect(rows[0]!.payloadJson).not.toContain('Секретний');
    expect(await notificationsOf(student.user.id)).toHaveLength(0);
  });

  it('a message from the customer notifies the student', async () => {
    const task = await activeTask();
    await post(task.id, { body: 'Привіт' }, customer.cookie);
    const rows = await notificationsOf(student.user.id);
    expect(rows).toHaveLength(1);
    expect(JSON.parse(rows[0]!.payloadJson).forCustomer).toBe(false);
  });

  it('a second message while the first notification is unread adds no new one; after reading, it does', async () => {
    const task = await activeTask();
    await post(task.id, { body: 'Раз' }, student.cookie);
    await post(task.id, { body: 'Два' }, student.cookie);
    expect(await notificationsOf(customer.user.id)).toHaveLength(1);

    await prisma.notification.updateMany({ where: { userId: customer.user.id }, data: { readAt: new Date() } });
    await post(task.id, { body: 'Три' }, student.cookie);
    expect(await notificationsOf(customer.user.id)).toHaveLength(2);
  });

  it('a refused message (closed chat) tells no one', async () => {
    const task = await createTask(customer.user.id, { status: 'done', executorId: student.user.id, publishedAt: new Date() });
    const res = await post(task.id, { body: 'Пізно' }, student.cookie);
    expect(res.status).toBe(409);
    expect(await notificationsOf(customer.user.id)).toHaveLength(0);
  });
});
