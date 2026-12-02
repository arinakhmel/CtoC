import { zodResolver } from '@hookform/resolvers/zod';
import { loginSchema, type LoginInput } from '@ctoc/shared';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ApiClientError } from '../../../lib/api';
import { markLoggedIn } from '../../../lib/queryClient';
import type { PageConfig } from '../../../routes.config';
import { login, type SessionUser } from '../queries/login';
import { ME_KEY } from '../queries/session';
import { ResendForm } from './ConfirmEmailPage';
import { TeamLogin } from '../components/TeamLogin';
import { PageTitle } from '../../../ui/PageTitle';
import { errorText } from '../../../lib/errorText';
import { useI18n } from '../../../lib/i18n';

/** Start page by role (US-45 checklist): student → feed, customer → «Мої завдання», moderator → verification queue. */
const HOME_BY_ROLE: Record<SessionUser['user']['role'], string> = {
  student: '/feed',
  customer: '/c/tasks',
  moderator: '/mod/verifications',
};

const messageFor = (code: string | undefined): string | undefined => (code ? errorText(code, 'INTERNAL_ERROR') : undefined);

/** /login: US-45. An unconfirmed user may log in but can only resend the confirmation email. */
export function LoginPage({ page }: { page: PageConfig }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { t } = useI18n();
  // US-46/S3: the visitor was sent here from a protected page, or the session expired during an action.
  const notice = (useLocation().state as { notice?: string } | null)?.notice;
  const sessionEnded = notice === 'AUTH_REQUIRED';
  const passwordWasReset = notice === 'PASSWORD_RESET'; // US-51: sent here after a successful reset
  const [unconfirmedEmail, setUnconfirmedEmail] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' } });

  const onSubmit = handleSubmit(async ({ email, password }) => {
    setFormError(null);
    try {
      const { user } = await login(email, password);
      markLoggedIn(queryClient);
      await queryClient.invalidateQueries({ queryKey: ME_KEY }); // the header now shows «Вийти»
      if (!user.emailConfirmed) {
        setUnconfirmedEmail(email);
        return;
      }
      navigate(HOME_BY_ROLE[user.role]);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setFormError(errorText(error.code));
      } else {
        setFormError(errorText('INTERNAL_ERROR'));
      }
    }
  });

  if (unconfirmedEmail !== null) {
    return (
      <article aria-labelledby="page-title">
        <h1 id="page-title"><PageTitle page={page} /></h1>
        <p role="alert">{errorText('EMAIL_NOT_CONFIRMED')}. {t('login.resendHint')}</p>
        <ResendForm defaultEmail={unconfirmedEmail} />
        <p>
          <Link to="/">{t('common.home')}</Link>
        </p>
      </article>
    );
  }

  return (
    <article aria-labelledby="page-title">
      <h1 id="page-title"><PageTitle page={page} /></h1>
      {sessionEnded && <p role="status">{errorText('AUTH_REQUIRED')}</p>}
      {passwordWasReset && <p role="status">{t('login.passwordChanged')}</p>}
      <form onSubmit={onSubmit} noValidate aria-label={t('login.form')}>
        <p>
          <label htmlFor="login-email">{t('account.email')}</label>
          <input id="login-email" type="email" autoComplete="email" aria-invalid={!!errors.email} aria-describedby="login-email-error" {...register('email')} />
          <span id="login-email-error" role="alert">
            {messageFor(errors.email?.message)}
          </span>
        </p>
        <p>
          <label htmlFor="login-password">{t('account.password')}</label>
          <input id="login-password" type="password" autoComplete="current-password" aria-invalid={!!errors.password} aria-describedby="login-password-error" {...register('password')} />
          <span id="login-password-error" role="alert">
            {messageFor(errors.password?.message)}
          </span>
        </p>
        {formError && <p role="alert">{formError}</p>}
        <button type="submit" disabled={isSubmitting}>
          {t('login.submit')}
        </button>
      </form>
      <TeamLogin />
      <p>
        <Link to="/forgot-password">{t('login.forgot')}</Link>
      </p>
      <p>
        <Link to="/register">{t('login.register')}</Link>
      </p>
      <p>
        <Link to="/">{t('common.home')}</Link>
      </p>
    </article>
  );
}
