import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { api } from '../helpers/app';
import { prisma, resetDb } from '../helpers/db';
import { createLoggedInUser } from '../helpers/factories';

/** The optional photo of a task (api.md §4.4a, §4.13): uploaded first, attached by `photoFileId`, shown to moderators and, once published, on the details page. */

const ORIGIN = 'http://localhost:5173';
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200)]);
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100)]);
const pdf = Buffer.concat([Buffer.from('%PDF-1.4'), Buffer.alloc(100)]);
const exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(100)]);

const taskBody = (extra: Record<string, unknown> = {}) => ({
  title: 'Логотип для кав’ярні',
  description: 'Потрібен простий логотип у двох кольорах.',
  priceKopecks: 40_000,
  deadlineAt: new Date(Date.now() + 7 * 24 * 3600_000).toISOString(),
  ...extra,
});
const upload = (cookie: string | null, bytes: Buffer, filename = 'photo.jpg') => {
  const request = api().post('/api/me/task-photo').set('Origin', ORIGIN);
  return (cookie ? request.set('Cookie', cookie) : request).attach('file', bytes, { filename, contentType: 'application/octet-stream' });
};
const create = (cookie: string, body: object) => api().post('/api/tasks').set('Cookie', cookie).set('Origin', ORIGIN).send(body);
const download = (cookie: string, fileId: string) => api().get(`/api/files/${fileId}`).set('Cookie', cookie);

beforeEach(async () => {
  await resetDb();
  rmSync(resolve(process.cwd(), 'data/test-uploads'), { recursive: true, force: true });
});

describe('US-16: the photo is optional', () => {
  it('US-16 sc.1 a task without a photo is created as before', async () => {
    const customer = await createLoggedInUser('customer');
    const res = await create(customer.cookie, taskBody());
    expect(res.status).toBe(201);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: res.body.task.id } })).photoFileId).toBeNull();
  });

  it('US-16 sc.1 a task with an uploaded photo keeps the link, and the photo is a task_photo owned by the customer', async () => {
    const customer = await createLoggedInUser('customer');
    const photo = await upload(customer.cookie, png, 'logo.png');
    expect(photo.status).toBe(201);
    expect(photo.body.photo).toEqual({ id: expect.any(String), mime: 'image/png', sizeBytes: png.length });
    expect(JSON.stringify(photo.body)).not.toMatch(/storage|sha256/i);

    const res = await create(customer.cookie, taskBody({ photoFileId: photo.body.photo.id }));

    expect(res.status).toBe(201);
    expect(res.body.task).not.toHaveProperty('photoFileId');
    const row = await prisma.task.findUniqueOrThrow({ where: { id: res.body.task.id }, include: { photoFile: true } });
    expect(row.photoFile).toMatchObject({ id: photo.body.photo.id, kind: 'task_photo', ownerId: customer.user.id });
  });
});

describe('POST /api/me/task-photo', () => {
  it('only a customer with a confirmed email: 401, 403 ROLE_FORBIDDEN, 403 EMAIL_NOT_CONFIRMED', async () => {
    const student = await createLoggedInUser('student');
    const unconfirmed = await createLoggedInUser('customer', { emailConfirmedAt: null });
    expect((await upload(null, jpeg)).status).toBe(401);
    const asStudent = await upload(student.cookie, jpeg);
    expect([asStudent.status, asStudent.body.error.code]).toEqual([403, 'ROLE_FORBIDDEN']);
    const asUnconfirmed = await upload(unconfirmed.cookie, jpeg);
    expect(asUnconfirmed.body.error.code).toBe('EMAIL_NOT_CONFIRMED');
    expect(await prisma.file.count()).toBe(0);
  });

  it('a PDF, an executable renamed to .jpg and an empty file are refused by content: 400 FILE_TYPE_NOT_ALLOWED / VALIDATION_FAILED', async () => {
    const customer = await createLoggedInUser('customer');
    const asPdf = await upload(customer.cookie, pdf, 'photo.jpg');
    expect([asPdf.status, asPdf.body.error.code]).toEqual([400, 'FILE_TYPE_NOT_ALLOWED']);
    const asExe = await upload(customer.cookie, exe, 'photo.jpg');
    expect(asExe.body.error.code).toBe('FILE_TYPE_NOT_ALLOWED');
    const empty = await upload(customer.cookie, Buffer.alloc(0), 'photo.jpg');
    expect(empty.status).toBe(400);
    expect(await prisma.file.count()).toBe(0);
  });

  it('exactly 10 MB is accepted, one byte more is 400 FILE_TOO_LARGE', async () => {
    const customer = await createLoggedInUser('customer');
    const max = 10 * 1024 * 1024;
    const exact = await upload(customer.cookie, Buffer.concat([jpeg, Buffer.alloc(max - jpeg.length)]));
    expect(exact.status).toBe(201);
    const over = await upload(customer.cookie, Buffer.concat([jpeg, Buffer.alloc(max + 1 - jpeg.length)]));
    expect([over.status, over.body.error.code]).toEqual([400, 'FILE_TOO_LARGE']);
  });
});

describe('POST /api/tasks with photoFileId', () => {
  it("another customer's photo, an unknown id, a malformed id and a file of another kind are 400 VALIDATION_FAILED on photoFileId and create no task", async () => {
    const owner = await createLoggedInUser('customer');
    const other = await createLoggedInUser('customer');
    const photo = (await upload(owner.cookie, jpeg)).body.photo.id as string;
    const document = await prisma.file.create({
      data: { ownerId: other.user.id, kind: 'student_document', storageKey: 'doc-key', originalName: 'd.pdf', mime: 'application/pdf', sizeBytes: 10, sha256: 'x' },
    });

    for (const id of [photo, '00000000-0000-4000-8000-000000000000', 'not-an-id', document.id]) {
      const res = await create(other.cookie, taskBody({ photoFileId: id }));
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
    }
    expect(await prisma.task.count()).toBe(0);
  });

  it('one photo cannot be attached to two tasks, also when two requests arrive at once', async () => {
    const customer = await createLoggedInUser('customer');
    const photo = (await upload(customer.cookie, jpeg)).body.photo.id as string;

    const results = await Promise.all([create(customer.cookie, taskBody({ photoFileId: photo })), create(customer.cookie, taskBody({ photoFileId: photo }))]);

    expect(results.map((r) => r.status).sort()).toEqual([201, 400]);
    expect(await prisma.task.count({ where: { photoFileId: photo } })).toBe(1);
  });
});

describe('who may download the photo', () => {
  it('the uploader and a moderator always; a student only once the task is published and open; another customer never', async () => {
    const customer = await createLoggedInUser('customer');
    const moderator = await createLoggedInUser('moderator');
    const student = await createLoggedInUser('student');
    const stranger = await createLoggedInUser('customer');
    const photo = (await upload(customer.cookie, jpeg)).body.photo.id as string;
    const task = (await create(customer.cookie, taskBody({ photoFileId: photo }))).body.task;

    // Waiting for moderation: only the uploader and moderators.
    expect((await download(moderator.cookie, photo)).status).toBe(200);
    expect((await download(customer.cookie, photo)).status).toBe(200);
    for (const other of [student, stranger]) {
      const res = await download(other.cookie, photo);
      expect([res.status, res.body.error.code]).toEqual([403, 'FILE_FORBIDDEN']);
    }

    // Published: a student who can open the task may see its photo; another customer still may not.
    await api().post(`/api/mod/tasks/${task.id}/publish`).set('Cookie', moderator.cookie).set('Origin', ORIGIN);
    const asStudent = await download(student.cookie, photo);
    expect(asStudent.status).toBe(200);
    expect(asStudent.headers['content-disposition']).toMatch(/attachment/);
    expect((await download(stranger.cookie, photo)).status).toBe(403);
  });

  it('the student loses access when the task leaves the feed: rejected, assigned, expired or cancelled', async () => {
    const customer = await createLoggedInUser('customer');
    const moderator = await createLoggedInUser('moderator');
    const student = await createLoggedInUser('student');
    const other = await createLoggedInUser('student');
    const photo = (await upload(customer.cookie, jpeg)).body.photo.id as string;
    const taskId = (await create(customer.cookie, taskBody({ photoFileId: photo }))).body.task.id as string;
    await api().post(`/api/mod/tasks/${taskId}/publish`).set('Cookie', moderator.cookie).set('Origin', ORIGIN);
    expect((await download(student.cookie, photo)).status).toBe(200);

    for (const change of [
      { status: 'in_progress', executorId: other.user.id }, // assigned
      { status: 'published', executorId: null, deadlineAt: new Date(Date.now() - 1000) }, // expired
      { status: 'cancelled', executorId: null, deadlineAt: new Date(Date.now() + 86_400_000) },
      { status: 'rejected' },
    ]) {
      await prisma.task.update({ where: { id: taskId }, data: change });
      const res = await download(student.cookie, photo);
      expect([res.status, res.body.error.code]).toEqual([403, 'FILE_FORBIDDEN']);
    }
  });

  it('a student with an unconfirmed email never gets it', async () => {
    const customer = await createLoggedInUser('customer');
    const moderator = await createLoggedInUser('moderator');
    const unconfirmed = await createLoggedInUser('student', { emailConfirmedAt: null });
    const photo = (await upload(customer.cookie, jpeg)).body.photo.id as string;
    const taskId = (await create(customer.cookie, taskBody({ photoFileId: photo }))).body.task.id as string;
    await api().post(`/api/mod/tasks/${taskId}/publish`).set('Cookie', moderator.cookie).set('Origin', ORIGIN);

    expect((await download(unconfirmed.cookie, photo)).status).toBe(403);
  });
});

describe('the photo on the student pages (api.md §4.13)', () => {
  async function publishedTask(withPhoto: boolean) {
    const customer = await createLoggedInUser('customer');
    const moderator = await createLoggedInUser('moderator');
    const photo = withPhoto ? ((await upload(customer.cookie, png, 'logo.png')).body.photo.id as string) : undefined;
    const taskId = (await create(customer.cookie, taskBody(photo ? { photoFileId: photo } : {}))).body.task.id as string;
    await api().post(`/api/mod/tasks/${taskId}/publish`).set('Cookie', moderator.cookie).set('Origin', ORIGIN);
    return { taskId, photo };
  }

  it('the details of a published task carry the photo (id, type, size) and nothing else about the file', async () => {
    const student = await createLoggedInUser('student');
    const { taskId, photo } = await publishedTask(true);

    const res = await api().get(`/api/tasks/${taskId}`).set('Cookie', student.cookie);

    expect(res.status).toBe(200);
    expect(res.body.task.photo).toEqual({ id: photo, mime: 'image/png', sizeBytes: png.length });
    expect(JSON.stringify(res.body)).not.toMatch(/storage|sha256|originalName/i);
  });

  it('the details of a task without a photo say photo: null', async () => {
    const student = await createLoggedInUser('student');
    const { taskId } = await publishedTask(false);

    const res = await api().get(`/api/tasks/${taskId}`).set('Cookie', student.cookie);

    expect(res.body.task.photo).toBeNull();
  });

  it('the feed previews never carry a photo, with or without one', async () => {
    const student = await createLoggedInUser('student');
    const withPhoto = await publishedTask(true);
    await publishedTask(false);

    const res = await api().get('/api/tasks').set('Cookie', student.cookie);

    expect(res.body.tasks).toHaveLength(2);
    for (const card of res.body.tasks) expect(card).not.toHaveProperty('photo');
    expect(JSON.stringify(res.body)).not.toContain(withPhoto.photo!);
  });

  it('the executor view of an assigned task and my/work have no photo', async () => {
    const student = await createLoggedInUser('student', { studentVerifiedAt: new Date() });
    const { taskId } = await publishedTask(true);
    await prisma.task.update({ where: { id: taskId }, data: { status: 'in_progress', executorId: student.user.id, assignedAt: new Date() } });

    const details = await api().get(`/api/tasks/${taskId}`).set('Cookie', student.cookie);
    const work = await api().get('/api/me/work').set('Cookie', student.cookie);

    expect(details.body.task).not.toHaveProperty('photo');
    for (const card of work.body.tasks) expect(card).not.toHaveProperty('photo');
  });
});

describe('the photo for moderators', () => {
  it('the moderator queue lists the photo (id, type, size) or null', async () => {
    const customer = await createLoggedInUser('customer');
    const moderator = await createLoggedInUser('moderator');
    const photo = (await upload(customer.cookie, jpeg)).body.photo.id as string;
    await create(customer.cookie, taskBody({ photoFileId: photo }));
    await create(customer.cookie, taskBody({ title: 'Без фото на цьому завданні' }));

    const res = await api().get('/api/mod/tasks').set('Cookie', moderator.cookie);

    const photos = (res.body.items as { photo: unknown }[]).map((item) => item.photo);
    expect(photos).toContainEqual({ id: photo, mime: 'image/jpeg', sizeBytes: jpeg.length });
    expect(photos).toContainEqual(null);
  });
});
