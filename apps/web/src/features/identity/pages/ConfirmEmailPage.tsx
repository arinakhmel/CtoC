import { zodResolver } from '@hookform/resolvers/zod';
import { resendConfirmationSchema, type ErrorCode, type ResendConfirmationInput } from '@ctoc/shared';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiClientError } from '../../../lib/api';
import type { PageConfig } from '../../../routes.config';
import { confirmEmail, resendConfirmation } from '../queries/confirmEmail';
import { PageTitle } from '../../../ui/PageTitle';
import { errorText } from '../../../lib/errorText';
import { useI18n } from '../../../lib/i18n';

type State = { kind: 'checking' } | { kind: 'confirmed' } | { kind: 'failed'; code: ErrorCode | 'NETWORK_ERROR' | 'UNKNOWN_ERROR' };

const messageFor = (code: string | undefined): string | undefined => (code ? errorText(code, 'INTERNAL_ERROR') : undefined);

/** /confirm-email: US-07. The emailed link opens this page with ?token=…; an expired link offers a resend. */
export function ConfirmEmailPage({ page }: { page: PageConfig }) {
  const { t } = useI18n();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [state, setState] = useState<State>(token ? { kind: 'checking' } : { kind: 'failed', code: 'TOKEN_INVALID' });
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return; // a token is single use: never send it twice
    started.current = true;
    confirmEmail(token).then(
      () => setState({ kind: 'confirmed' }),
      (error: unknown) => setState({ kind: 'failed', code: error instanceof ApiClientError ? error.code : 'UNKNOWN_ERROR' }),
    );
  }, [token]);

  return (
    <article aria-labelledby="page-title">
      <h1 id="page-title"><PageTitle page={page} /></h1>
      {state.kind === 'checking' && <p role="status">{t('confirm.checking')}</p>}
      {state.kind === 'confirmed' && (
        <>
          <p role="status">{t('confirm.done')}</p>
          <p>
            <Link to="/login">{t('login.submit')}</Link>
          </p>
        </>
      )}
      {state.kind === 'failed' && (
        <>
          <p role="alert">{messageFor(state.code)}</p>
          {(state.code === 'TOKEN_EXPIRED' || state.code === 'TOKEN_INVALID') && <ResendForm />}
        </>
      )}
      <p>
        <Link to="/">{t('common.home')}</Link>
      </p>
    </article>
  );
}

/** Also used on /login for a user whose email is not confirmed yet (US-45, US-07/S3). */
export function ResendForm({ defaultEmail = '' }: { defaultEmail?: string }) {
  const { t } = useI18n();
  const [sent, setSent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResendConfirmationInput>({ resolver: zodResolver(resendConfirmationSchema), defaultValues: { email: defaultEmail } });

  const onSubmit = handleSubmit(async ({ email }) => {
    setFormError(null);
    try {
      await resendConfirmation(email);
      setSent(true);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setFormError(errorText(error.code));
      } else {
        setFormError(errorText('INTERNAL_ERROR'));
      }
    }
  });

  if (sent) return <p role="status">{t('confirm.sent')}</p>;

  return (
    <form onSubmit={onSubmit} noValidate aria-label={t('confirm.resendForm')}>
      <p>
        <label htmlFor="resend-email">{t('account.email')}</label>
        <input id="resend-email" type="email" autoComplete="email" aria-invalid={!!errors.email} aria-describedby="resend-email-error" {...register('email')} />
        <span id="resend-email-error" role="alert">
          {messageFor(errors.email?.message)}
        </span>
      </p>
      {formError && <p role="alert">{formError}</p>}
      <button type="submit" disabled={isSubmitting}>
        {t('confirm.resend')}
      </button>
    </form>
  );
}
