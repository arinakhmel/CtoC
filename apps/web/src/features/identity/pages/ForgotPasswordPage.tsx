import { zodResolver } from '@hookform/resolvers/zod';
import { forgotPasswordSchema, MESSAGES_UK, type ForgotPasswordInput } from '@ctoc/shared';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { ApiClientError } from '../../../lib/api';
import type { PageConfig } from '../../../routes.config';
import { PageTitle } from '../../../ui/PageTitle';
import { requestPasswordReset } from '../queries/passwordReset';

const messageFor = (code: string | undefined): string | undefined =>
  code ? (MESSAGES_UK as Record<string, string>)[code] ?? MESSAGES_UK.INTERNAL_ERROR : undefined;

/** /forgot-password: US-51. The answer is the same for any email, so the page never says whether the account exists. */
export function ForgotPasswordPage({ page }: { page: PageConfig }) {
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
        setFormError(error.code === 'NETWORK_ERROR' ? 'Немає зв’язку із сервером. Спробуйте ще раз.' : (messageFor(error.code) ?? MESSAGES_UK.INTERNAL_ERROR));
      } else {
        setFormError(MESSAGES_UK.INTERNAL_ERROR);
      }
    }
  });

  return (
    <article aria-labelledby="page-title">
      <h1 id="page-title"><PageTitle page={page} /></h1>
      {sent ? (
        <p role="status">Якщо така пошта є в системі, ми надіслали лист із посиланням для скидання пароля. Посилання діє 1 годину.</p>
      ) : (
        <form onSubmit={onSubmit} noValidate aria-label="Запит посилання для скидання пароля">
          <p>
            <label htmlFor="forgot-email">Електронна пошта</label>
            <input id="forgot-email" type="email" autoComplete="email" aria-invalid={!!errors.email} aria-describedby="forgot-email-error" {...register('email')} />
            <span id="forgot-email-error" role="alert">
              {messageFor(errors.email?.message)}
            </span>
          </p>
          {formError && <p role="alert">{formError}</p>}
          <button type="submit" disabled={isSubmitting}>
            Надіслати посилання
          </button>
        </form>
      )}
      <p>
        <Link to="/login">Повернутися до входу</Link>
      </p>
    </article>
  );
}
