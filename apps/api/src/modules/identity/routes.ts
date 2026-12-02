import {
  confirmEmailSchema,
  forgotPasswordSchema,
  loginSchema,
  putSkillsSchema,
  registerSchema,
  resendConfirmationSchema,
  resetPasswordSchema,
  teamCodeSchema,
  teamLoginSchema,
  updateProfileSchema,
} from '@ctoc/shared';
import { Router } from 'express';
import { requireUser, SESSION_COOKIE, sessionCookieOf } from '../../http/auth';
import { failureLimiter, rateLimit } from '../../http/rate-limit';
import { validateBody } from '../../http/validate';
import { ApiError } from '../../errors';
import { serializeConfirmed, serializeMe, serializePublicProfile, serializeRegistered } from './serializer';
import {
  checkTeamCode,
  confirmEmail,
  getPublicProfile,
  login,
  logout,
  register,
  requestPasswordReset,
  resendConfirmation,
  resetPassword,
  setMyBio,
  setMySkills,
  suggestSkills,
  teamLogin,
  teamLoginEnabled,
} from './service';

export function identityRouter(): Router {
  const router = Router();
  // 10 sign-ups per hour per IP (proposal; api.md §1 lists 429 for register).
  router.post('/auth/register', rateLimit({ max: 10, windowMs: 3600_000 }), validateBody(registerSchema), async (req, res) => {
    const user = await register(req.body);
    res.status(201).json(serializeRegistered(user));
  });

  router.post('/auth/confirm-email', validateBody(confirmEmailSchema), async (req, res) => {
    const user = await confirmEmail(req.body.token);
    res.status(200).json(serializeConfirmed(user));
  });

  // 5 resends per hour per IP (proposal).
  router.post('/auth/resend-confirmation', rateLimit({ max: 5, windowMs: 3600_000 }), validateBody(resendConfirmationSchema), async (req, res) => {
    await resendConfirmation(req.body.email);
    res.status(202).end();
  });

  // US-51. 5 requests per hour per IP, the same as the resend (proposal, OQ-49). Always 202: it never shows whether the email exists.
  router.post('/auth/forgot-password', rateLimit({ max: 5, windowMs: 3600_000 }), validateBody(forgotPasswordSchema), async (req, res) => {
    await requestPasswordReset(req.body.email);
    res.status(202).end();
  });

  // US-51. 10 attempts per hour per IP (proposal, OQ-49). No session is created: the user logs in with the new password.
  router.post('/auth/reset-password', rateLimit({ max: 10, windowMs: 3600_000 }), validateBody(resetPasswordSchema), async (req, res) => {
    await resetPassword(req.body.token, req.body.password);
    res.status(204).end();
  });

  // 5 failed logins per 15 minutes per IP (proposal, US-45/S3). Successful logins are not counted.
  const loginFailures = failureLimiter({ max: 5, windowMs: 15 * 60_000 });
  router.post('/auth/login', loginFailures.check, validateBody(loginSchema), async (req, res) => {
    try {
      const { user, sessionId, maxAgeMs } = await login(req.body.email, req.body.password);
      loginFailures.reset(req);
      res.cookie(SESSION_COOKIE, sessionId, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: maxAgeMs,
      });
      res.status(200).json(serializeMe(user));
    } catch (error) {
      if (error instanceof ApiError && error.code === 'INVALID_CREDENTIALS') loginFailures.fail(req);
      throw error;
    }
  });

  // ADR-0010: the team quick login. Wrong codes share the limiter style of the login (5 failures per 15 minutes per IP).
  const teamFailures = failureLimiter({ max: 5, windowMs: 15 * 60_000 });
  router.get('/auth/team-login', (_req, res) => {
    res.json({ enabled: teamLoginEnabled() });
  });
  router.post('/auth/team-login/check', teamFailures.check, validateBody(teamCodeSchema), (req, res) => {
    try {
      checkTeamCode(req.body.code);
      res.status(204).end();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'INVALID_CREDENTIALS') teamFailures.fail(req);
      throw error;
    }
  });
  router.post('/auth/team-login', teamFailures.check, validateBody(teamLoginSchema), async (req, res) => {
    try {
      const { user, sessionId, maxAgeMs } = await teamLogin(req.body.code, req.body.account);
      teamFailures.reset(req);
      res.cookie(SESSION_COOKIE, sessionId, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: maxAgeMs,
      });
      res.status(200).json(serializeMe(user));
    } catch (error) {
      if (error instanceof ApiError && error.code === 'INVALID_CREDENTIALS') teamFailures.fail(req);
      throw error;
    }
  });

  // US-46. Access "A": any logged-in user. The Origin check of app.ts has already run (the request carries the cookie).
  router.post('/auth/logout', requireUser, async (req, res) => {
    await logout(sessionCookieOf(req));
    res.clearCookie(SESSION_COOKIE, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/' });
    res.status(204).end();
  });

  router.get('/me', requireUser, (req, res) => {
    res.json(serializeMe(req.user!));
  });

  // Public (A-16). no-store comes from the API-wide middleware of app.ts: a badge granted by a moderator must show on the next request (US-09/S3).
  router.get('/profiles/:userId', async (req, res) => {
    const { user, skills, bio, experience } = await getPublicProfile(req.params.userId);
    res.json(serializePublicProfile(user, skills, bio, experience));
  });

  // US-11. Unknown keys are stripped by the shared schema.
  router.put('/me/profile', requireUser, validateBody(updateProfileSchema), async (req, res) => {
    res.json({ bio: await setMyBio(req.user!, req.body.bio) });
  });

  // US-10. The body is replaced as a whole; unknown keys are stripped by the shared schema.
  router.put('/me/skills', requireUser, validateBody(putSkillsSchema), async (req, res) => {
    res.json({ skills: await setMySkills(req.user!, req.body.skills) });
  });

  router.get('/skills', requireUser, async (req, res) => {
    const query = typeof req.query.query === 'string' ? req.query.query.slice(0, 40) : '';
    res.json({ skills: await suggestSkills(query) });
  });
  return router;
}
