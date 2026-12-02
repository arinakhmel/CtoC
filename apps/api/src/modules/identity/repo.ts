import type { Prisma } from '@prisma/client';
import { prisma } from '../../platform/db';

export type Tx = Prisma.TransactionClient;

export const isUniversityDomainListed = async (domain: string): Promise<boolean> =>
  (await prisma.universityDomain.findUnique({ where: { domain } })) !== null;

export const insertUser = (
  tx: Tx,
  data: { email: string; passwordHash: string; displayName: string; role: 'student' | 'customer' },
) => tx.user.create({ data });

export const insertConfirmToken = (tx: Tx, data: { userId: string; tokenHash: string; expiresAt: Date }) =>
  tx.emailToken.create({ data: { ...data, purpose: 'confirm_email' } });

export const insertResetToken = (tx: Tx, data: { userId: string; tokenHash: string; expiresAt: Date }) =>
  tx.emailToken.create({ data: { ...data, purpose: 'reset_password' } });

/** A new reset request invalidates the older unused reset links of the user (US-51). */
export const invalidateUnusedResetTokens = (tx: Tx, userId: string, now: Date) =>
  tx.emailToken.updateMany({ where: { userId, purpose: 'reset_password', usedAt: null }, data: { usedAt: now } });

export const setPasswordHash = (tx: Tx, userId: string, passwordHash: string) =>
  tx.user.update({ where: { id: userId }, data: { passwordHash } });

/** US-51: after a reset no old session may stay valid. */
export const deleteSessionsOfUser = (tx: Tx, userId: string) => tx.session.deleteMany({ where: { userId } });

export const findUserByEmail = (email: string) => prisma.user.findUnique({ where: { email } });

export const findTokenByHash = (tx: Tx, tokenHash: string) => tx.emailToken.findUnique({ where: { tokenHash } });

/** Single use: only an unused, unexpired token can be consumed. Zero rows means it cannot. */
export const consumeToken = (tx: Tx, id: string, now: Date) =>
  tx.emailToken.updateMany({ where: { id, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } });

export const confirmUser = (tx: Tx, userId: string, now: Date) =>
  tx.user.updateMany({ where: { id: userId, emailConfirmedAt: null }, data: { emailConfirmedAt: now } });

/** A resend invalidates older unused confirmation tokens of the user (domain-model.md, [prop]). */
export const invalidateUnusedConfirmTokens = (tx: Tx, userId: string, now: Date) =>
  tx.emailToken.updateMany({ where: { userId, purpose: 'confirm_email', usedAt: null }, data: { usedAt: now } });

export const findUserById = (tx: Tx, id: string) => tx.user.findUniqueOrThrow({ where: { id } });

export const insertSession = (data: { id: string; userId: string; expiresAt: Date }) => prisma.session.create({ data });

/** A session is valid only while `expiresAt > now`. */
export const findValidSession = (idHash: string, now: Date) =>
  prisma.session.findFirst({ where: { id: idHash, expiresAt: { gt: now } }, include: { user: true } });

/** US-46. One conditional statement: the count says whether this session existed (0 for a second, parallel logout). */
export const deleteSessionById = (idHash: string) => prisma.session.deleteMany({ where: { id: idHash } });

export const deleteExpiredSessions = (now: Date) => prisma.session.deleteMany({ where: { expiresAt: { lte: now } } });

/** Only student accounts have a public profile (A-16). Anything else is the same as a missing account. */
export const findStudentById = (id: string) => prisma.user.findFirst({ where: { id, role: 'student' } });

/**
 * Case-insensitive for ASCII (SQLite NOCASE, the same collation as the unique index). Cyrillic letters in
 * different case may become two skill rows, which only adds noise to the suggestions.
 */
export const findSkillByName = async (tx: Tx, name: string) => {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM skills WHERE name = ${name} COLLATE NOCASE LIMIT 1`;
  return rows[0] ?? null;
};

export const insertSkill = (tx: Tx, name: string) => tx.skill.create({ data: { name, inCatalog: false } });

/** Replaces the whole set of a profile. The primary key (user_id, skill_id) prevents duplicates. */
export const replaceProfileSkills = async (tx: Tx, userId: string, skillIds: string[]) => {
  await tx.profileSkill.deleteMany({ where: { userId } });
  await tx.profileSkill.createMany({ data: skillIds.map((skillId) => ({ userId, skillId })) });
};

export const listCatalogSkillNames = async () =>
  (await prisma.skill.findMany({ where: { inCatalog: true }, select: { name: true } })).map((skill) => skill.name);

export const listSkillNames = async (userId: string) =>
  (await prisma.profileSkill.findMany({ where: { userId }, include: { skill: true } })).map((row) => row.skill.name);

/** One atomic statement: creates the profile row on the first save, updates it afterwards (US-11). */
export const upsertBio = (userId: string, bio: string) =>
  prisma.studentProfile.upsert({ where: { userId }, create: { userId, bio }, update: { bio } });

export const findBio = async (userId: string): Promise<string> =>
  (await prisma.studentProfile.findUnique({ where: { userId }, select: { bio: true } }))?.bio ?? '';

/** US-24. The students among these ids, their skill names and their bios, in three queries (no query per student). */
export async function findProfilesOf(userIds: string[]) {
  const [users, skillRows, bioRows] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: userIds }, role: 'student' } }),
    prisma.profileSkill.findMany({ where: { userId: { in: userIds } }, include: { skill: true } }),
    prisma.studentProfile.findMany({ where: { userId: { in: userIds } }, select: { userId: true, bio: true } }),
  ]);
  return { users, skillRows, bioRows };
}
