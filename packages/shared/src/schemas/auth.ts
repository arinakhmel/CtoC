import { z } from 'zod';
import { LIMITS } from '../limits';
import { emailSchema, studentEmailSchema } from './email';
import { countCharacters } from './profile';

/** US-44. 2 to 60 characters, counted as code points like the database CHECK `length(display_name)`, so an emoji counts as 1. */
export const displayNameSchema = z
  .string({ required_error: 'VALIDATION_FAILED', invalid_type_error: 'VALIDATION_FAILED' })
  .trim()
  .refine((name) => countCharacters(name) >= LIMITS.displayName.min && countCharacters(name) <= LIMITS.displayName.max, {
    message: 'VALIDATION_FAILED',
  });

export const passwordSchema = z
  .string({ required_error: 'VALIDATION_FAILED', invalid_type_error: 'VALIDATION_FAILED' })
  .min(LIMITS.passwordMinLength, 'VALIDATION_FAILED');

/** US-06 (student, university email), US-43 (customer, any email), US-44 (display name). */
export const registerSchema = z.discriminatedUnion(
  'role',
  [
    z.object({
      role: z.literal('student'),
      email: studentEmailSchema,
      displayName: displayNameSchema,
      password: passwordSchema,
    }),
    z.object({
      role: z.literal('customer'),
      email: emailSchema,
      displayName: displayNameSchema,
      password: passwordSchema,
    }),
  ],
  { errorMap: () => ({ message: 'VALIDATION_FAILED' }) },
);
export type RegisterInput = z.infer<typeof registerSchema>;

/** US-45. Deliberately no password rules here: a wrong password is a 401, not a 400. */
export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'VALIDATION_FAILED'),
});
export type LoginInput = z.infer<typeof loginSchema>;

/** US-07/S1, S2. The token comes from the emailed link. */
export const confirmEmailSchema = z.object({
  token: z.string({ required_error: 'TOKEN_INVALID', invalid_type_error: 'TOKEN_INVALID' }).trim().min(1, 'TOKEN_INVALID'),
});
export type ConfirmEmailInput = z.infer<typeof confirmEmailSchema>;

/** US-07/S3. Public: the user may not be able to log in before confirming (ADR-0006, api.md). */
export const resendConfirmationSchema = z.object({ email: emailSchema });
export type ResendConfirmationInput = z.infer<typeof resendConfirmationSchema>;

/** The demo accounts the team can open without a password (ADR-0010). */
export const TEAM_LOGIN_ACCOUNTS = ['student', 'customer', 'moderator'] as const;
export type TeamLoginAccount = (typeof TEAM_LOGIN_ACCOUNTS)[number];

/** ADR-0010: the team code alone (to check it), or the code and the demo account to open. */
export const teamCodeSchema = z.object({
  code: z.string({ required_error: 'VALIDATION_FAILED', invalid_type_error: 'VALIDATION_FAILED' }).min(1, 'VALIDATION_FAILED').max(64, 'VALIDATION_FAILED'),
});
export const teamLoginSchema = teamCodeSchema.extend({
  account: z.enum(TEAM_LOGIN_ACCOUNTS, { errorMap: () => ({ message: 'VALIDATION_FAILED' }) }),
});
export type TeamLoginInput = z.infer<typeof teamLoginSchema>;

/** US-51. Public request for a reset link. Same shape as the resend of US-07/S3. */
export const forgotPasswordSchema = z.object({ email: emailSchema });
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

/** US-51/S1, S2. The token comes from the emailed link; the new password follows the sign-up rule. */
export const resetPasswordSchema = z.object({
  token: z.string({ required_error: 'TOKEN_INVALID', invalid_type_error: 'TOKEN_INVALID' }).trim().min(1, 'TOKEN_INVALID'),
  password: passwordSchema,
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

/** US-51/S1. The form also asks to repeat the password; only `token` and `password` are sent to the API. */
export const resetPasswordFormSchema = z
  .object({ password: passwordSchema, confirmPassword: z.string() })
  .refine((value) => value.password === value.confirmPassword, { path: ['confirmPassword'], message: 'VALIDATION_FAILED' });
export type ResetPasswordFormInput = z.infer<typeof resetPasswordFormSchema>;
