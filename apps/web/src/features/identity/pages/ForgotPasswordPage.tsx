import { zodResolver } from '@hookform/resolvers/zod';
import { forgotPasswordSchema, type ForgotPasswordInput } from '@ctoc/shared';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { ApiClientError } from '../../../lib/api';
import type { PageConfig } from '../../../routes.config';
import { PageTitle } from '../../../ui/PageTitle';
import { requestPasswordReset } from '../queries/passwordReset';
import { errorText } from '../../../lib/errorText';
import { useI18n } from '../../../lib/i18n';

const messageFor = (code: string | undefined): string | undefined => (code ? errorText(code, 'INTERNAL_ERROR') : undefined);

/** /forgot-password: US-51. The answer is the same for any email, so the page never says whether the account exists. */
export function ForgotPasswordPage({ page }: { page: PageConfig }) {
  const { t } = useI18n();
  const [sent, setSent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordInput>({ resolver: zodResolver(forgotPasswordSchema), defaultValues: { email: '' } });

  const onSubmit = handleSubmit(async ({ email }) => {
    setFormError(null);
    try {
      await requestPasswordReset(email);
      setSent(true);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setFormError(errorText(error.code));
      } else {
        setFormError(errorText('INTERNAL_ERROR'));
      }
    }
  });

  return (
    <article aria-labelledby="page-title">
      <h1 id="page-title"><PageTitle page={page} /></h1>
      {sent ? (
        <p role="status">{t('forgot.sent')}</p>
      ) : (
        <form onSubmit={onSubmit} noValidate aria-label={t('forgot.form')}>
          <p>
            <label htmlFor="forgot-email">{t('account.email')}</label>
            <input id="forgot-email" type="email" autoComplete="email" aria-invalid={!!errors.email} aria-describedby="forgot-email-error" {...register('email')} />
            <span id="forgot-email-error" role="alert">
              {messageFor(errors.email?.message)}
            </span>
          </p>
          {formError && <p role="alert">{formError}</p>}
          <button type="submit" disabled={isSubmitting}>
            {t('forgot.submit')}
          </button>
        </form>
      )}
      <p>
        <Link to="/login">{t('forgot.back')}</Link>
      </p>
    </article>
  );
}
