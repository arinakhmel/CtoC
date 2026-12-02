import { zodResolver } from '@hookform/resolvers/zod';
import { resetPasswordFormSchema, type ResetPasswordFormInput } from '@ctoc/shared';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ApiClientError } from '../../../lib/api';
import type { PageConfig } from '../../../routes.config';
import { PageTitle } from '../../../ui/PageTitle';
import { resetPassword } from '../queries/passwordReset';
import { errorText } from '../../../lib/errorText';
import { useI18n } from '../../../lib/i18n';

const messageFor = (code: string | undefined): string | undefined => (code ? errorText(code, 'INTERNAL_ERROR') : undefined);

/** /reset-password?token=…: US-51. The emailed link opens this page. A dead link offers a new request. */
export function ResetPasswordPage({ page }: { page: PageConfig }) {
  const navigate = useNavigate();
  const { t } = useI18n();
  const token = useSearchParams()[0].get('token') ?? '';
  const [failedCode, setFailedCode] = useState<string | null>(token ? null : 'TOKEN_INVALID');
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordFormInput>({ resolver: zodResolver(resetPasswordFormSchema), defaultValues: { password: '', confirmPassword: '' } });

  const onSubmit = handleSubmit(async ({ password }) => {
    setFormError(null);
    try {
      await resetPassword(token, password);
      navigate('/login', { state: { notice: 'PASSWORD_RESET' } });
    } catch (error) {
      if (error instanceof ApiClientError && (error.code === 'TOKEN_EXPIRED' || error.code === 'TOKEN_INVALID')) {
        setFailedCode(error.code);
      } else if (error instanceof ApiClientError) {
        setFormError(errorText(error.code));
      } else {
        setFormError(errorText('INTERNAL_ERROR'));
      }
    }
  });

  if (failedCode !== null) {
    return (
      <article aria-labelledby="page-title">
        <h1 id="page-title"><PageTitle page={page} /></h1>
        <p role="alert">{failedCode === 'TOKEN_EXPIRED' ? t('reset.expired') : messageFor(failedCode)}</p>
        <p>
          <Link to="/forgot-password">{t('reset.again')}</Link>
        </p>
      </article>
    );
  }

  return (
    <article aria-labelledby="page-title">
      <h1 id="page-title"><PageTitle page={page} /></h1>
      <form onSubmit={onSubmit} noValidate aria-label={t('reset.form')}>
        <p>
          <label htmlFor="reset-password">{t('reset.password')}</label>
          <input id="reset-password" type="password" autoComplete="new-password" aria-invalid={!!errors.password} aria-describedby="reset-password-error" {...register('password')} />
          <span id="reset-password-error" role="alert">
            {messageFor(errors.password?.message)}
          </span>
        </p>
        <p>
          <label htmlFor="reset-confirm">{t('reset.confirm')}</label>
          <input id="reset-confirm" type="password" autoComplete="new-password" aria-invalid={!!errors.confirmPassword} aria-describedby="reset-confirm-error" {...register('confirmPassword')} />
          <span id="reset-confirm-error" role="alert">
            {errors.confirmPassword ? t('reset.mismatch') : ''}
          </span>
        </p>
        {formError && <p role="alert">{formError}</p>}
        <button type="submit" disabled={isSubmitting}>
          {t('reset.submit')}
        </button>
      </form>
    </article>
  );
}
