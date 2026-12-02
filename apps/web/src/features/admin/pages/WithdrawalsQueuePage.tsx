import { LIMITS, MESSAGES_UK, WITHDRAWAL_STATUSES, type WithdrawalStatus } from '@ctoc/shared';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiClientError } from '../../../lib/api';
import { useI18n, type MessageKey } from '../../../lib/i18n';
import { formatDate, formatUah } from '../../../lib/money';
import type { PageConfig } from '../../../routes.config';
import { useDecideWithdrawal, useWithdrawalQueue, type ModWithdrawal } from '../queries/withdrawals';
import { PageTitle } from '../../../ui/PageTitle';

const messageFor = (code: string): string =>
  code === 'NETWORK_ERROR' ? 'Немає зв’язку із сервером. Спробуйте ще раз.' : ((MESSAGES_UK as Record<string, string>)[code] ?? MESSAGES_UK.INTERNAL_ERROR);
const codeOf = (error: unknown): string => (error instanceof ApiClientError ? error.code : 'UNKNOWN_ERROR');

/** «4111 1111 1111 1111»: easier to copy into a banking app without a mistake. */
const groupCard = (digits: string) => digits.replace(/(\d{4})(?=\d)/g, '$1 ');

/** One request of the queue, with the moderator's two decisions. «Відхилити» asks for the reason the student will see. */
function WithdrawalItem({ withdrawal, decide }: { withdrawal: ModWithdrawal; decide: ReturnType<typeof useDecideWithdrawal> }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const busy = decide.isPending && decide.variables?.id === withdrawal.id;
  const titleId = `withdrawal-${withdrawal.id}`;
  const { t } = useI18n();

  return (
    <article aria-labelledby={titleId}>
      <h2 id={titleId}>
        {formatUah(withdrawal.amountKopecks)} {t('modWd.for')} <Link to={`/u/${withdrawal.student.id}`}>{withdrawal.student.displayName}</Link>
      </h2>
      <p>
        {t('modWd.card')} {withdrawal.cardNumber ? <strong>{groupCard(withdrawal.cardNumber)}</strong> : <>•••• {withdrawal.cardLast4}</>}
      </p>
      <p>
        {t('common.status')} <strong className="status-pill" data-status={withdrawal.status}>{t(`status.withdrawal.${withdrawal.status}` as MessageKey)}</strong>, {t('modWd.submitted')} <time dateTime={withdrawal.createdAt}>{formatDate(withdrawal.createdAt)}</time>
      </p>
      {withdrawal.reason && <p>{t('modWd.reason', { reason: withdrawal.reason })}</p>}

      {withdrawal.status === 'requested' && !rejecting && (
        <p>
          <button type="button" disabled={busy} onClick={() => decide.mutate({ id: withdrawal.id, action: 'mark-paid' })}>
            {t('modWd.markPaid')}
          </button>{' '}
          <button type="button" disabled={busy} onClick={() => setRejecting(true)}>
            {t('common.reject')}
          </button>
        </p>
      )}

      {withdrawal.status === 'requested' && rejecting && (
        <form
          aria-label={t('modWd.rejectForm')}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (reason.trim() === '') {
              setReasonError(MESSAGES_UK.REASON_REQUIRED);
              return;
            }
            decide.mutate({ id: withdrawal.id, action: 'reject', reason: reason.trim() });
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
 * /mod/withdrawals: US-36, A-10 (OQ-10, OQ-42). The moderator's queue of withdrawal requests. The money is sent by hand outside
 * the platform, so a `requested` item shows the full card number; then the moderator marks it paid, or rejects it with a reason
 * and the money goes back to the student's balance. A decision someone else already made is 409 ALREADY_DECIDED: the message is
 * shown and the queue is fetched again.
 */
export function WithdrawalsQueuePage({ page }: { page: PageConfig }) {
  const navigate = useNavigate();
  const [status, setStatus] = useState<WithdrawalStatus>('requested');
  const queue = useWithdrawalQueue(status);
  const decide = useDecideWithdrawal();
  const { t } = useI18n();

  const loadCode = queue.isError ? codeOf(queue.error) : null;
  const decideCode = decide.isError ? codeOf(decide.error) : null;

  useEffect(() => {
    if (loadCode === 'AUTH_REQUIRED' || decideCode === 'AUTH_REQUIRED') navigate('/login', { replace: true });
  }, [loadCode, decideCode, navigate]);

  const shownError = [decideCode, loadCode].find((code) => code && code !== 'AUTH_REQUIRED');

  return (
    <article aria-labelledby="page-title">
      <h1 id="page-title"><PageTitle page={page} /></h1>
      <p>{t('modWd.lead')}</p>

      <fieldset className="segment-radios">
        <legend>{t('modWd.show')}</legend>
        {WITHDRAWAL_STATUSES.map((value) => (
          <label key={value}>
            <input type="radio" name="withdrawal-status" value={value} checked={status === value} onChange={() => setStatus(value)} />
            {t(`status.withdrawal.${value}` as MessageKey)}
          </label>
        ))}
      </fieldset>

      {shownError && <p role="alert">{messageFor(shownError)}</p>}
      {decide.isSuccess && (
        <p role="status">
          {decide.data.withdrawal.status === 'paid' ? t('modWd.paid') : t('modWd.rejected')}
        </p>
      )}

      {queue.isPending && <p>{t('common.loading')}</p>}
      {queue.isSuccess && queue.data.length === 0 && <p>{t('modWd.empty', { status: t(`status.withdrawal.${status}` as MessageKey) })}</p>}
      {queue.isSuccess && queue.data.length > 0 && (
        <ul aria-label={t('modWd.list')} className="finance-list">
          {queue.data.map((withdrawal) => (
            <li key={withdrawal.id}>
              <WithdrawalItem withdrawal={withdrawal} decide={decide} />
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}
