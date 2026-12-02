import { useEffect } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiClientError } from '../../../lib/api';
import { formatDeadline } from '../../../lib/money';
import { ChatPanel } from '../../chat/components/ChatPanel';
import { ResultUpload } from '../../delivery/components/ResultUpload';
import { PayoutBreakdown } from '../../payments/components/PayoutBreakdown';
import { PriceBlock } from '../components/PriceBlock';
import { useTask } from '../queries/task';
import { errorText } from '../../../lib/errorText';
import { useI18n, type MessageKey } from '../../../lib/i18n';

const messageFor = (code: string): string => errorText(code);

/**
 * /work/:taskId: US-22. The executor's card of the active task: the full terms, the deadline in the browser's local time
 * zone (sc.3) and the agreed price (for a done task, the payout breakdown of US-35), and the chat with the customer (US-23), and the result upload (US-27). The submit (US-28),
 * the lock in review (US-29) and the revision comment (US-32, US-33) come with their own stories.
 */
export function WorkTaskPage() {
  const { taskId = '' } = useParams();
  const navigate = useNavigate();
  const task = useTask(taskId);
  const { t } = useI18n();

  const errorCode = task.isError ? (task.error instanceof ApiClientError ? task.error.code : 'UNKNOWN_ERROR') : null;

  useEffect(() => {
    if (errorCode === 'AUTH_REQUIRED') navigate('/login', { replace: true });
  }, [errorCode, navigate]);

  // Only the executor's view carries `status` (api.md §4.13a). A task a student merely sees in the feed has none, and is
  // not shown as an agreed task here.
  const loaded = task.data && !task.isError ? task.data : null;
  const shown = loaded?.status ? loaded : null;
  const notMine = loaded !== null && shown === null;

  return (
    <article aria-labelledby="page-title">
      <h1 id="page-title">{shown ? shown.title : t('workspace.task')}</h1>

      {errorCode && errorCode !== 'AUTH_REQUIRED' && (
        <p role="alert">
          {messageFor(errorCode)}{' '}
          {errorCode === 'EMAIL_NOT_CONFIRMED' && <Link to="/confirm-email">{t('common.confirmEmail')}</Link>}
        </p>
      )}

      {task.isPending && <p role="status">{t('common.loading')}</p>}

      {notMine && <p role="alert">{errorText('NOT_FOUND')}</p>}

      {shown && (
        <>
          <p>
            {t('common.status')} <strong className="status-pill" data-status={shown.status}>{t(`status.task.${shown.status}` as MessageKey)}</strong>
          </p>
          <h2>{t('workspace.terms')}</h2>
          <p>{shown.description}</p>
          {shown.status === 'done' && shown.commissionKopecks !== null && shown.netKopecks !== null ? (
            // US-35 sc.1: a finished task shows the payout breakdown, from the snapshot of the task (A-07), never recalculated.
            <section aria-labelledby="payout-title">
              <h2 id="payout-title">{t('workspace.payout')}</h2>
              <PayoutBreakdown grossKopecks={shown.priceKopecks} commissionKopecks={shown.commissionKopecks} netKopecks={shown.netKopecks} />
            </section>
          ) : (
            <PriceBlock priceKopecks={shown.priceKopecks} netKopecks={shown.netKopecks} grossLabel={t('workspace.agreedPrice')} />
          )}
          <p>
            {t('task.deadline')} <time dateTime={shown.deadlineAt}>{formatDeadline(shown.deadlineAt)}</time>
          </p>
          <ResultUpload taskId={shown.id} status={shown.status} />
          <ChatPanel taskId={shown.id} status={shown.status} />
        </>
      )}

      <p>
        <Link to="/me/work">{t('workspace.back')}</Link>
      </p>
    </article>
  );
}
