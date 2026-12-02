import { LIMITS, MESSAGES_UK } from '@ctoc/shared';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { API_BASE_URL, ApiClientError } from '../../../lib/api';
import { useI18n, type MessageKey } from '../../../lib/i18n';
import { formatDate } from '../../../lib/money';
import type { PageConfig } from '../../../routes.config';
import { useDecideVerification, useVerificationQueue, type ModVerification } from '../queries/verifications';
import { PageTitle } from '../../../ui/PageTitle';
import { SampleStudentCard } from '../components/SampleStudentCard';

const messageFor = (code: string): string =>
  code === 'NETWORK_ERROR' ? 'Немає зв’язку із сервером. Спробуйте ще раз.' : ((MESSAGES_UK as Record<string, string>)[code] ?? MESSAGES_UK.INTERNAL_ERROR);
const codeOf = (error: unknown): string => (error instanceof ApiClientError ? error.code : 'UNKNOWN_ERROR');

/** One document of the queue. «Відхилити» asks for the reason the student will read. */
function VerificationItem({ item, decide }: { item: ModVerification; decide: ReturnType<typeof useDecideVerification> }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const busy = decide.isPending && decide.variables?.id === item.id;
  const titleId = `verification-${item.id}`;
  const { t } = useI18n();

  return (
    <article aria-labelledby={titleId}>
      <h2 id={titleId}>{item.student.displayName}</h2>
      <p>
        {t('modVer.submitted', { email: item.student.email })} <time dateTime={item.createdAt}>{formatDate(item.createdAt)}</time>
      </p>
      <p className="card-status">
        {t('common.status')} <strong className="status-pill" data-status={item.status}>{t(`status.verification.${item.status}` as MessageKey)}</strong>
      </p>
      <p>
        <a href={`${API_BASE_URL}/files/${encodeURIComponent(item.file.id)}`} target="_blank" rel="noreferrer">
          {t('modVer.open')}
        </a>{' '}
        ({item.file.originalName})
      </p>

      {!rejecting && (
        <p>
          <button type="button" disabled={busy} onClick={() => decide.mutate({ id: item.id, action: 'approve' })}>
            {t('modVer.approve')}
          </button>{' '}
          <button type="button" disabled={busy} onClick={() => setRejecting(true)}>
            {t('common.reject')}
          </button>
        </p>
      )}

      {rejecting && (
        <form
          aria-label={t('modVer.rejectForm')}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (reason.trim() === '') {
              setReasonError(MESSAGES_UK.REASON_REQUIRED);
              return;
            }
            decide.mutate({ id: item.id, action: 'reject', reason: reason.trim() });
          }}
        >
          <label htmlFor={`${titleId}-reason`}>{t('common.reasonForStudent')}</label>
          <textarea
            id={`${titleId}-reason`}
            value={reason}
            maxLength={LIMITS.moderationReasonMax}
            aria-invalid={reasonError ? true : undefined}
            aria-describedby={reasonError ? `${titleId}-reason-error` : undefined}
            onChange={(event) => {
              setReason(event.target.value);
              setReasonError(null);
            }}
          />
          {reasonError && (
            <p id={`${titleId}-reason-error`} role="alert">
              {reasonError}
            </p>
          )}
          <button type="submit" disabled={busy}>
            {t('common.confirmReject')}
          </button>{' '}
          <button type="button" disabled={busy} onClick={() => setRejecting(false)}>
            {t('common.cancel')}
          </button>
        </form>
      )}
    </article>
  );
}

/**
 * /mod/verifications: US-39. The moderator's queue of student documents (Telegram stays an additional way, OQ-21). The moderator opens
 * the document, then approves (the student gets the badge) or rejects with a reason the student reads. A document someone else
 * already decided is 409 ALREADY_DECIDED: the message is shown and the queue is fetched again, so the row leaves it.
 */
export function VerificationsQueuePage({ page }: { page: PageConfig }) {
  const navigate = useNavigate();
  const queue = useVerificationQueue();
  const decide = useDecideVerification();
  const { t } = useI18n();

  const loadCode = queue.isError ? codeOf(queue.error) : null;
  const decideCode = decide.isError ? codeOf(decide.error) : null;

  useEffect(() => {
    if (loadCode === 'AUTH_REQUIRED' || decideCode === 'AUTH_REQUIRED') navigate('/login', { replace: true });
  }, [loadCode, decideCode, navigate]);

  const shownError = [decideCode, loadCode].find((code) => code && code !== 'AUTH_REQUIRED');
  // US-39 sc.3: someone who is not a moderator gets only the access message, not the moderator's instructions.
  const forbidden = loadCode === 'ROLE_FORBIDDEN';

  if (forbidden) {
    return (
      <article aria-labelledby="page-title">
        <h1 id="page-title"><PageTitle page={page} /></h1>
        <p role="alert">{messageFor('ROLE_FORBIDDEN')}</p>
        <p>
          <Link to="/">{t('common.home')}</Link>
        </p>
      </article>
    );
  }

  return (
    <article aria-labelledby="page-title">
      <h1 id="page-title"><PageTitle page={page} /></h1>
      <p className="page-lead">
        {t('modVer.lead1')} <strong className="status-pill" data-status="pending">{t('status.verification.pending')}</strong>. {t('modVer.lead2')}
      </p>

      {shownError && <p role="alert">{messageFor(shownError)}</p>}
      {decide.isSuccess && (
        <p role="status">{decide.data.verification.status === 'approved' ? t('modVer.approved') : t('modVer.rejected')}</p>
      )}

      {queue.isPending && <p>{t('common.loading')}</p>}
      {queue.isSuccess && queue.data.length === 0 && <p className="empty-filter">{t('modVer.empty')}</p>}
      {queue.isSuccess && queue.data.length > 0 && (
        <ul aria-label={t('modVer.list')}>
          {queue.data.map((item) => (
            <li key={item.id}>
              <VerificationItem item={item} decide={decide} />
            </li>
          ))}
        </ul>
      )}

      <SampleStudentCard />
    </article>
  );
}
