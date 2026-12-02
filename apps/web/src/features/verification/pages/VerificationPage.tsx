import { checkDocumentUpload } from '@ctoc/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiClientError } from '../../../lib/api';
import type { PageConfig } from '../../../routes.config';
import { getMyVerification, submitVerification, type Verification } from '../queries/verification';
import { PageTitle } from '../../../ui/PageTitle';
import { errorText } from '../../../lib/errorText';
import { useI18n, type MessageKey } from '../../../lib/i18n';

const messageFor = (code: string): string => errorText(code);

/** /me/verification: US-08. A student uploads a JPG, PNG or PDF and sees the status of the request. */
export function VerificationPage({ page }: { page: PageConfig }) {
  const { t, lang } = useI18n();
  const [loaded, setLoaded] = useState(false);
  const [verification, setVerification] = useState<Verification | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    getMyVerification().then(
      (result) => {
        if (!active) return;
        setVerification(result.verification);
        setLoaded(true);
      },
      (error: unknown) => {
        if (!active) return;
        setLoadError(messageFor(error instanceof ApiClientError ? error.code : 'UNKNOWN_ERROR'));
        setLoaded(true);
      },
    );
    return () => {
      active = false;
    };
  }, []);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    if (!file) {
      setFormError(messageFor('VALIDATION_FAILED'));
      return;
    }
    // The same rules as the server (shared). The server still checks the content of the file.
    const rejected = checkDocumentUpload({ mime: file.type, sizeBytes: file.size, fileName: file.name });
    if (rejected) {
      setFormError(messageFor(rejected));
      return;
    }
    setSubmitting(true);
    try {
      const result = await submitVerification(file);
      setVerification(result.verification);
      setFile(null);
    } catch (error) {
      setFormError(messageFor(error instanceof ApiClientError ? error.code : 'UNKNOWN_ERROR'));
    } finally {
      setSubmitting(false);
    }
  };

  const pending = verification?.status === 'pending';
  const approved = verification?.status === 'approved';

  return (
    <article aria-labelledby="page-title">
      <h1 id="page-title"><PageTitle page={page} /></h1>

      {loadError && (
        <p role="alert">
          {loadError}{' '}
          <Link to="/login">{t('login.submit')}</Link>
        </p>
      )}

      {loaded && !loadError && verification && (
        <section aria-labelledby="status-title">
          <h2 id="status-title">{t('verify.status')}</h2>
          <p role="status">{lang === 'en' ? t(`status.verification.${verification.status}` as MessageKey) : verification.label}</p>
          {verification.status === 'rejected' && verification.reason && <p>{t('verify.reason', { reason: verification.reason })}</p>}
        </section>
      )}

      {loaded && !loadError && !pending && !approved && (
        <form onSubmit={onSubmit} noValidate aria-label={t('verify.form')}>
          <p>
            <label htmlFor="document">{t('verify.document')}</label>
            <input
              id="document"
              type="file"
              accept="image/jpeg,image/png,application/pdf"
              aria-describedby="document-error"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
          </p>
          <p id="document-error" role="alert">
            {formError}
          </p>
          <button type="submit" disabled={submitting}>
            {t('verify.submit')}
          </button>
        </form>
      )}

      <p>
        <Link to="/">{t('common.home')}</Link>
      </p>
    </article>
  );
}
