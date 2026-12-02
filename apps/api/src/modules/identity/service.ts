import { emailDomain, type RegisterInput, type TeamLoginAccount } from '@ctoc/shared';
import { Prisma, type User } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { createHash, timingSafeEqual } from 'node:crypto';
import { ApiError } from '../../errors';
import { prisma } from '../../platform/db';
import { getMailer } from '../../platform/ports/mailer';
import { assertStudentWithConfirmedEmail } from './policy';
import {
  CONFIRM_TOKEN_TTL_MS,
  RESET_TOKEN_TTL_MS,
  generateSessionId,
  generateToken as defaultGenerateToken,
  hashSessionId,
  hashToken,
  matchSkillSuggestions,
  SESSION_TTL_MS,
  sortSkillNames,
  tokenFailure,
} from './domain';
import {
  confirmUser,
  deleteExpiredSessions,
  deleteSessionsOfUser,
  deleteSessionById,
  consumeToken,
  findTokenByHash,
  findProfilesOf,
  findSkillByName,
  findStudentById,
  findUserByEmail,
  findUserById,
  insertConfirmToken,
  insertResetToken,
  insertSession,
  insertSkill,
  insertUser,
  invalidateUnusedConfirmTokens,
  invalidateUnusedResetTokens,
  isUniversityDomainListed,
  listCatalogSkillNames,
  listSkillNames,
  replaceProfileSkills,
  setPasswordHash,
  upsertBio,
  findBio,
} from './repo';
import { serializeProfileCard } from './serializer';
import { listExperienceRecords } from '../experience/service';

const appUrl = () => process.env.APP_URL ?? 'http://localhost:5173';

/** Sent after the transaction. A failed send never fails the request (integrations.md). */
async function sendConfirmationEmail(to: string, token: string): Promise<void> {
  const link = `${appUrl()}/confirm-email?token=${encodeURIComponent(token)}`;
  try {
    await getMailer().send({
      to,
      subject: 'Підтвердіть електронну пошту в CtoC',
      text: `Щоб активувати акаунт, відкрийте посилання (діє 24 години): ${link}`,
      link,
    });
  } catch (error) {
    console.error('Confirmation email was not sent', error);
  }
}

/**
 * US-06 / US-43. Creates an unconfirmed account and its confirmation token in one transaction
 * (INV-01 is the unique email index), then sends the email.
 */
export async function register(input: RegisterInput, deps: { generateToken?: () => string } = {}) {
  if (input.role === 'student' && !(await isUniversityDomainListed(emailDomain(input.email)))) {
    throw new ApiError('EMAIL_DOMAIN_NOT_ALLOWED', { details: [{ field: 'email', code: 'EMAIL_DOMAIN_NOT_ALLOWED' }] });
  }

  const passwordHash = await bcrypt.hash(input.password, 10);
  const token = (deps.generateToken ?? defaultGenerateToken)();

  const user = await prisma.$transaction(async (tx) => {
    let created;
    try {
      created = await insertUser(tx, {
        email: input.email,
        passwordHash,
        displayName: input.displayName,
        role: input.role,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ApiError('EMAIL_TAKEN', { details: [{ field: 'email', code: 'EMAIL_TAKEN' }] });
      }
      throw error;
    }
    await insertConfirmToken(tx, {
      userId: created.id,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + CONFIRM_TOKEN_TTL_MS),
    });
    return created;
  });

  await sendConfirmationEmail(user.email, token);
  return user;
}

/**
 * US-07/S1, S2. The token is consumed by a conditional update (single use, not expired), and the
 * account is confirmed in the same transaction. Two concurrent requests: one wins, one gets TOKEN_INVALID.
 */
export async function confirmEmail(token: string) {
  const tokenHash = hashToken(token);
  return prisma.$transaction(async (tx) => {
    const now = new Date();
    const row = await findTokenByHash(tx, tokenHash);
    if (!row || row.purpose !== 'confirm_email') throw new ApiError('TOKEN_INVALID');

    const consumed = await consumeToken(tx, row.id, now);
    if (consumed.count === 0) throw new ApiError(tokenFailure(row, now));

    await confirmUser(tx, row.userId, now); // already confirmed by another means: nothing to change
    return findUserById(tx, row.userId);
  });
}

/**
 * US-07/S3. Public (the user may not be able to log in yet). Older unused tokens are invalidated and a
 * new one is stored in one transaction. An unknown email gets the same silent answer as a known one.
 */
export async function resendConfirmation(email: string, deps: { generateToken?: () => string } = {}) {
  const user = await findUserByEmail(email);
  if (!user) return;
  if (user.emailConfirmedAt !== null) throw new ApiError('EMAIL_ALREADY_CONFIRMED');

  const token = (deps.generateToken ?? defaultGenerateToken)();
  await prisma.$transaction(async (tx) => {
    await invalidateUnusedConfirmTokens(tx, user.id, new Date());
    await insertConfirmToken(tx, {
      userId: user.id,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + CONFIRM_TOKEN_TTL_MS),
    });
  });
  await sendConfirmationEmail(user.email, token);
}

/** Sent after the transaction. A failed send never fails the request (integrations.md). */
async function sendResetEmail(to: string, token: string): Promise<void> {
  const link = `${appUrl()}/reset-password?token=${encodeURIComponent(token)}`;
  try {
    await getMailer().send({
      to,
      subject: 'Скидання пароля в CtoC',
      text: `Щоб встановити новий пароль, відкрийте посилання (діє 1 годину). Якщо це були не ви, просто проігноруйте лист: ${link}`,
      link,
    });
  } catch (error) {
    console.error('Password reset email was not sent', error);
  }
}

/**
 * US-51/S1, S3. Public. Older unused reset tokens are invalidated and a new one is stored in one transaction, then the
 * email goes out. An unknown email gets the same silent answer as a known one and no email (the answer never shows
 * whether an account exists). An unconfirmed account may reset too: the reset does not confirm the email (OQ-49).
 */
export async function requestPasswordReset(email: string, deps: { generateToken?: () => string } = {}) {
  const user = await findUserByEmail(email);
  if (!user) return;

  const token = (deps.generateToken ?? defaultGenerateToken)();
  await prisma.$transaction(async (tx) => {
    await invalidateUnusedResetTokens(tx, user.id, new Date());
    await insertResetToken(tx, {
      userId: user.id,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
    });
  });
  await sendResetEmail(user.email, token);
}

/**
 * US-51/S1, S2. In one transaction: the token is consumed by a conditional update (single use, not expired), the
 * password is replaced and every session of the user is deleted. Two concurrent requests with one link: one wins,
 * the other gets TOKEN_INVALID. A confirmation token is not a reset token (purpose is checked). The hash is computed
 * before the transaction so the write lock is not held during bcrypt.
 */
export async function resetPassword(token: string, newPassword: string) {
  const tokenHash = hashToken(token);
  const passwordHash = await bcrypt.hash(newPassword, 10);
  await prisma.$transaction(async (tx) => {
    const now = new Date();
    const row = await findTokenByHash(tx, tokenHash);
    if (!row || row.purpose !== 'reset_password') throw new ApiError('TOKEN_INVALID');

    const consumed = await consumeToken(tx, row.id, now);
    if (consumed.count === 0) throw new ApiError(tokenFailure(row, now));

    await setPasswordHash(tx, row.userId, passwordHash);
    await deleteSessionsOfUser(tx, row.userId);
  });
}

/** Compared when the email is unknown, so both failures take about the same time (US-45/S2). */
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

/**
 * US-45. Wrong password and unknown email are the same INVALID_CREDENTIALS. An unconfirmed user may log in
 * (they can only resend the confirmation email). Returns the cookie value: only its hash is stored.
 */
export async function login(email: string, password: string) {
  const user = await findUserByEmail(email);
  const passwordOk = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !passwordOk) throw new ApiError('INVALID_CREDENTIALS');

  return startSession(user);
}

/** A new session for a user who has proved who they are (password, or the team code of ADR-0010). */
async function startSession(user: User) {
  const now = new Date();
  const sessionId = generateSessionId();
  await deleteExpiredSessions(now);
  await insertSession({ id: hashSessionId(sessionId), userId: user.id, expiresAt: new Date(now.getTime() + SESSION_TTL_MS) });
  return { user, sessionId, maxAgeMs: SESSION_TTL_MS };
}

/**
 * ADR-0010: the team quick login. On only when TEAM_LOGIN_CODE is set on the server; the code never reaches the browser.
 * The accounts are the demo accounts named in the environment (defaults: the seed accounts).
 */
export const teamLoginEnabled = (): boolean => (process.env.TEAM_LOGIN_CODE ?? '').length > 0;

const TEAM_ACCOUNT_EMAIL: Record<TeamLoginAccount, () => string> = {
  student: () => process.env.TEAM_LOGIN_STUDENT_EMAIL ?? 'seed.student@ctoc.local',
  customer: () => process.env.TEAM_LOGIN_CUSTOMER_EMAIL ?? 'seed.customer@ctoc.local',
  moderator: () => process.env.TEAM_LOGIN_MODERATOR_EMAIL ?? process.env.SEED_MODERATOR_EMAIL ?? 'moderator@ctoc.local',
};

/** Compares the codes in constant time (both hashed first, so the length does not leak either). */
const sameCode = (given: string, expected: string): boolean =>
  timingSafeEqual(createHash('sha256').update(given).digest(), createHash('sha256').update(expected).digest());

/** 404 when the feature is off (as if the endpoint did not exist), 401 INVALID_CREDENTIALS for a wrong code. */
export function checkTeamCode(code: string): void {
  if (!teamLoginEnabled()) throw new ApiError('NOT_FOUND');
  if (!sameCode(code, process.env.TEAM_LOGIN_CODE!)) throw new ApiError('INVALID_CREDENTIALS');
}

/** Opens a demo account with the team code. 404 NOT_FOUND when that demo account does not exist in this database. */
export async function teamLogin(code: string, account: TeamLoginAccount) {
  checkTeamCode(code);
  const user = await findUserByEmail(TEAM_ACCOUNT_EMAIL[account]().trim().toLowerCase());
  if (!user) throw new ApiError('NOT_FOUND');
  return startSession(user);
}

/**
 * US-46. Ends the session of this cookie only (the user's other sessions stay). The delete is one statement and its count
 * is checked: a session that is already gone (a parallel logout) is AUTH_REQUIRED, like a request with no session.
 */
export async function logout(sessionId: string | undefined): Promise<void> {
  const { count } = await deleteSessionById(hashSessionId(sessionId ?? ''));
  if (count === 0) throw new ApiError('AUTH_REQUIRED');
}

/** US-09, US-37, US-38. A missing account and a non-student account are both NOT_FOUND, so the URL reveals nothing. */
export async function getPublicProfile(userId: string) {
  const user = await findStudentById(userId);
  if (!user) throw new ApiError('NOT_FOUND');
  return {
    user,
    skills: sortSkillNames(await listSkillNames(user.id)),
    bio: await findBio(user.id),
    experience: await listExperienceRecords(user.id), // US-37, US-38: through the experience service (ADR-0002)
  };
}

/**
 * US-24. The public profile cards of several students at once, by id: for a list that shows each applicant. A card is the
 * profile of api.md §4.9 (id, name, verified, skills, bio), built here so that other modules get it ready and never import
 * the identity serializer (ADR-0002 rule 4). An id that is not a student account is absent from the map, like the 404 of
 * the single lookup.
 */
export async function getPublicProfiles(userIds: string[]) {
  const { users, skillRows, bioRows } = await findProfilesOf([...new Set(userIds)]);
  const profiles = new Map<string, ReturnType<typeof serializeProfileCard>>();
  for (const user of users) {
    const skills = skillRows.filter((row) => row.userId === user.id).map((row) => row.skill.name);
    const bio = bioRows.find((row) => row.userId === user.id)?.bio ?? '';
    profiles.set(user.id, serializeProfileCard(user, sortSkillNames(skills), bio));
  }
  return profiles;
}

/**
 * US-10. Replaces the whole skill set of the student in one transaction: each name reuses the existing skill
 * (case-insensitive) or creates one with in_catalog = 0. A failure leaves the previous set untouched.
 * The shared schema has already checked the 20-skill limit, the length and the duplicates.
 */
export async function setMySkills(user: User, skills: string[]): Promise<string[]> {
  assertStudentWithConfirmedEmail(user);
  await prisma.$transaction(async (tx) => {
    const ids: string[] = [];
    for (const name of skills) {
      const existing = await findSkillByName(tx, name);
      ids.push(existing ? existing.id : (await insertSkill(tx, name)).id);
    }
    await replaceProfileSkills(tx, user.id, [...new Set(ids)]);
  });
  return sortSkillNames(await listSkillNames(user.id));
}

/** US-10. Catalogue suggestions for the skill field. Any logged-in user may ask. */
export async function suggestSkills(query: string): Promise<string[]> {
  return matchSkillSuggestions(await listCatalogSkillNames(), query);
}

/**
 * US-11. Saves the «Про мене» text exactly as typed (no trimming, so emoji and line breaks round-trip).
 * The 500-character limit is the shared schema, with the database CHECK as the safety net.
 */
export async function setMyBio(user: User, bio: string): Promise<string> {
  assertStudentWithConfirmedEmail(user);
  return (await upsertBio(user.id, bio)).bio;
}
