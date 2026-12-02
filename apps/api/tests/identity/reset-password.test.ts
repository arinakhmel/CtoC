import bcrypt from 'bcryptjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { generateToken, hashToken, RESET_TOKEN_TTL_MS } from '../../src/modules/identity/domain';
import * as repo from '../../src/modules/identity/repo';
import { clearOutbox, consoleMailer, getOutbox, setMailer } from '../../src/platform/ports/mailer';
import { api } from '../helpers/app';
import { prisma, resetDb } from '../helpers/db';

const EMAIL = 'user@university.edu.ua';
const OLD_PASSWORD = 'old-secret-pass';
const NEW_PASSWORD = 'new-secret-pass';

beforeEach(async () => {
  vi.restoreAllMocks();
  await resetDb();
  clearOutbox();
  setMailer(consoleMailer);
});

const makeUser = (overrides: Record<string, unknown> = {}) =>
  prisma.user.create({
    data: {
      email: EMAIL,
      passwordHash: bcrypt.hashSync(OLD_PASSWORD, 4),
      displayName: 'Олена Коваль',
      role: 'student',
      emailConfirmedAt: new Date(),
      ...overrides,
    },
  });

/** Asks for the link through the API and returns the token from the email, like a user would. */
async function requestLink(email = EMAIL): Promise<string> {
  const res = await api().post('/api/auth/forgot-password').send({ email });
  expect(res.status).toBe(202);
  const mail = getOutbox().filter((m) => m.to === email).at(-1)!;
  return new URL(mail.link!).searchParams.get('token')!;
}

const login = (password: string) => api().post('/api/auth/login').send({ email: EMAIL, password });
const reset = (token: string, password = NEW_PASSWORD) => api().post('/api/auth/reset-password').send({ token, password });

describe('POST /api/auth/forgot-password and /api/auth/reset-password', () => {
  it('US-51 sc.1 the emailed link sets a new password, ends every session and the new password logs in', async () => {
    const user = await makeUser();
    const cookie = (await login(OLD_PASSWORD)).headers['set-cookie'] as unknown as string[];
    await login(OLD_PASSWORD); // a second session
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(2);
    const token = await requestLink();

    const res = await reset(token);

    expect(res.status).toBe(204);
    expect(res.body).toEqual({});
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(0);
    const me = await api().get('/api/me').set('Cookie', cookie);
    expect(me.status).toBe(401);
    expect((await login(OLD_PASSWORD)).status).toBe(401);
    expect((await login(NEW_PASSWORD)).status).toBe(200);
    const stored = await prisma.emailToken.findUniqueOrThrow({ where: { tokenHash: hashToken(token) } });
    expect(stored.usedAt).not.toBeNull();
    expect(stored.purpose).toBe('reset_password');
  });

  it('US-51 sc.1 the request stores a hashed token that lives one hour and the email carries the reset link', async () => {
    await makeUser();
    const before = Date.now();
    const token = await requestLink();

    const stored = await prisma.emailToken.findUniqueOrThrow({ where: { tokenHash: hashToken(token) } });
    expect(stored.purpose).toBe('reset_password');
    expect(stored.tokenHash).not.toBe(token);
    const lifetime = stored.expiresAt.getTime() - before;
    expect(lifetime).toBeGreaterThan(RESET_TOKEN_TTL_MS - 5000);
    expect(lifetime).toBeLessThanOrEqual(RESET_TOKEN_TTL_MS + 5000);
    expect(new URL(getOutbox().at(-1)!.link!).pathname).toBe('/reset-password');
  });

  it('US-51 sc.1 a new request invalidates the older link', async () => {
    await makeUser();
    const first = await requestLink();
    const second = await requestLink();

    expect((await reset(first)).body.error.code).toBe('TOKEN_INVALID');
    expect((await reset(second)).status).toBe(204);
  });

  it('US-51 sc.1 an unconfirmed account can reset the password and stays unconfirmed', async () => {
    const user = await makeUser({ emailConfirmedAt: null });
    const token = await requestLink();

    expect((await reset(token)).status).toBe(204);

    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).emailConfirmedAt).toBeNull();
    expect((await login(NEW_PASSWORD)).status).toBe(200);
  });

  it('US-51 sc.1 race: two requests with one link, one wins and the other is TOKEN_INVALID', async () => {
    await makeUser();
    const token = await requestLink();

    const results = await Promise.all([reset(token, 'first-new-pass'), reset(token, 'second-new-pass')]);

    expect(results.map((r) => r.status).sort()).toEqual([204, 400]);
    expect(results.find((r) => r.status === 400)!.body.error.code).toBe('TOKEN_INVALID');
    const winner = results[0]!.status === 204 ? 'first-new-pass' : 'second-new-pass';
    expect((await login(winner)).status).toBe(200);
  });

  it('US-51 sc.1 rollback: when the sessions cannot be ended, the password and the token stay as they were', async () => {
    const user = await makeUser();
    await login(OLD_PASSWORD);
    const token = await requestLink();
    vi.spyOn(repo, 'deleteSessionsOfUser').mockRejectedValueOnce(new Error('boom'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const res = await reset(token);

    expect(res.status).toBe(500);
    const after = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after.passwordHash).toBe(user.passwordHash);
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(1);
    expect((await prisma.emailToken.findUniqueOrThrow({ where: { tokenHash: hashToken(token) } })).usedAt).toBeNull();
    expect((await reset(token)).status).toBe(204); // the link still works
  });

  it('US-51 sc.2 an expired link is TOKEN_EXPIRED and the password does not change', async () => {
    const user = await makeUser();
    const token = await requestLink();
    await prisma.emailToken.update({ where: { tokenHash: hashToken(token) }, data: { expiresAt: new Date(Date.now() - 1000) } });

    const res = await reset(token);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('TOKEN_EXPIRED');
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).passwordHash).toBe(user.passwordHash);
    expect((await login(OLD_PASSWORD)).status).toBe(200);
  });

  it('US-51 sc.2 a link that was already used is TOKEN_INVALID', async () => {
    await makeUser();
    const token = await requestLink();
    await reset(token);

    const res = await reset(token, 'third-new-pass');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('TOKEN_INVALID');
    expect((await login(NEW_PASSWORD)).status).toBe(200);
  });

  it('US-51 sc.2 an unknown token and an email-confirmation token are TOKEN_INVALID', async () => {
    const user = await makeUser();
    const confirmToken = generateToken();
    await prisma.emailToken.create({
      data: { userId: user.id, purpose: 'confirm_email', tokenHash: hashToken(confirmToken), expiresAt: new Date(Date.now() + 100000) },
    });

    for (const token of ['never-issued', confirmToken]) {
      const res = await reset(token);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('TOKEN_INVALID');
    }
    expect((await login(OLD_PASSWORD)).status).toBe(200);
    expect((await prisma.emailToken.findUniqueOrThrow({ where: { tokenHash: hashToken(confirmToken) } })).usedAt).toBeNull();
  });

  it('US-51 sc.2 a missing token is TOKEN_INVALID and a short password is VALIDATION_FAILED', async () => {
    await makeUser();
    const token = await requestLink();

    const noToken = await api().post('/api/auth/reset-password').send({ password: NEW_PASSWORD });
    expect(noToken.status).toBe(400);
    expect(noToken.body.error.code).toBe('TOKEN_INVALID');

    const short = await reset(token, 'short');
    expect(short.status).toBe(400);
    expect(short.body.error.code).toBe('VALIDATION_FAILED');
    expect((await reset(token)).status).toBe(204); // the failed attempt did not spend the link
  });

  it('US-51 sc.3 an unknown email gets the same 202 as a known one and no email is sent', async () => {
    await makeUser();
    const known = await api().post('/api/auth/forgot-password').send({ email: EMAIL });
    expect(getOutbox()).toHaveLength(1);
    clearOutbox();

    const unknown = await api().post('/api/auth/forgot-password').send({ email: 'nobody@university.edu.ua' });

    expect(unknown.status).toBe(known.status);
    expect(unknown.status).toBe(202);
    expect(unknown.body).toEqual(known.body);
    expect(unknown.text).toBe(known.text);
    expect(getOutbox()).toHaveLength(0);
    expect(await prisma.emailToken.count({ where: { purpose: 'reset_password' } })).toBe(1);
  });

  it('US-51 sc.3 the request normalises the email and rejects a malformed one', async () => {
    await makeUser();

    expect((await api().post('/api/auth/forgot-password').send({ email: ' USER@University.EDU.UA ' })).status).toBe(202);
    expect(getOutbox()).toHaveLength(1);
    const bad = await api().post('/api/auth/forgot-password').send({ email: 'nope' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('US-51 sc.3 a failed email send does not fail the request', async () => {
    await makeUser();
    setMailer({
      send: async () => {
        throw new Error('smtp down');
      },
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const res = await api().post('/api/auth/forgot-password').send({ email: EMAIL });

    expect(res.status).toBe(202);
  });

  it('US-51 the request endpoint is rate limited (5 per hour per IP)', async () => {
    const app = api();
    const statuses: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      statuses.push((await app.post('/api/auth/forgot-password').send({ email: 'nobody@university.edu.ua' })).status);
    }
    expect(statuses).toEqual([202, 202, 202, 202, 202, 429]);
  });

  it('US-51 the reset endpoint is rate limited (10 per hour per IP)', async () => {
    const app = api();
    let last = 0;
    for (let i = 0; i < 11; i += 1) last = (await app.post('/api/auth/reset-password').send({ token: 'x', password: NEW_PASSWORD })).status;
    expect(last).toBe(429);
  });
});
