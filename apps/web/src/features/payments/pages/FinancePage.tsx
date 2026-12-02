import { MESSAGES_UK } from '@ctoc/shared';
import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiClientError } from '../../../lib/api';
import { useI18n } from '../../../lib/i18n';
import { formatDate, formatUah } from '../../../lib/money';
import type { PageConfig } from '../../../routes.config';
import { PayoutBreakdown } from '../components/PayoutBreakdown';
import { WithdrawalForm } from '../components/WithdrawalForm';
import { WithdrawalList } from '../components/WithdrawalList';
import { useFinance } from '../queries/finance';
import { useMyWithdrawals } from '../queries/withdrawals';
import { PageTitle } from '../../../ui/PageTitle';

const messageFor = (code: string): string =>
  code === 'NETWORK_ERROR' ? 'Немає зв’язку із сервером. Спробуйте ще раз.' : ((MESSAGES_UK as Record<string, string>)[code] ?? MESSAGES_UK.INTERNAL_ERROR);

/**
 * /me/finance: US-34, US-35. The student's balance «Доступно до виведення» and, for each task they were paid for, the three
 * amounts «Загальна сума / Комісія платформи / До отримання». All numbers come from the API (the snapshot of the task, A-07):
 * nothing is calculated here, and every amount goes through the one formatter of kopecks. Each task is a card whose three
 * amounts stack on a narrow screen (the same `price-block` rows as the task price), so none of them needs a sideways scroll.
 * Below the balance, the withdrawal to a card and the list of the student's requests (US-36).
 */
export function FinancePage({ page }: { page: PageConfig }) {
  const navigate = useNavigate();
  const finance = useFinance();
  const withdrawals = useMyWithdrawals();
  const { t } = useI18n();

  const errorCode = finance.isError ? (finance.error instanceof ApiClientError ? finance.error.code : 'UNKNOWN_ERROR') : null;

  useEffect(() => {
    if (errorCode === 'AUTH_REQUIRED') navigate('/login', { replace: true });
  }, [errorCode, navigate]);

  return (
    <article aria-labelledby="page-title">
      <h1 id="page-title"><PageTitle page={page} /></h1>

      {errorCode && errorCode !== 'AUTH_REQUIRED' && (
        <p role="alert">
          {messageFor(errorCode)}{' '}
          {errorCode === 'STUDENT_NOT_VERIFIED' && <Link to="/me/verification">{t('common.verify')}</Link>}
          {errorCode === 'EMAIL_NOT_CONFIRMED' && <Link to="/confirm-email">{t('common.confirmEmail')}</Link>}
        </p>
      )}

      {finance.isPending && <p role="status">{t('common.loading')}</p>}

      {finance.isSuccess && (
        <>
          <section aria-labelledby="finance-balance" className="finance-balance">
            <h2 id="finance-balance">{t('finance.available')}</h2>
            <p>
              <strong>{formatUah(finance.data.balance.availableKopecks)}</strong>
            </p>
          </section>

          <WithdrawalForm availableKopecks={finance.data.balance.availableKopecks} />
          {withdrawals.isSuccess && <WithdrawalList withdrawals={withdrawals.data} />}

          <section aria-labelledby="finance-tasks">
            <h2 id="finance-tasks">{t('finance.tasks')}</h2>
            {finance.data.tasks.length === 0 ? (
              <p role="status">
                {t('finance.noTasks')}{' '}
                <Link to="/me/work">{t('finance.toWork')}</Link>
              </p>
            ) : (
              <ul className="finance-list" aria-label={t('finance.tasks')}>
                {finance.data.tasks.map((task) => (
                  <li key={task.taskId}>
                    <article aria-labelledby={`finance-${task.taskId}`}>
                      <h3 id={`finance-${task.taskId}`}>{task.title}</h3>
                      <p>
                        {t('finance.paidAt')} <time dateTime={task.paidAt}>{formatDate(task.paidAt)}</time>
                      </p>
                      <PayoutBreakdown grossKopecks={task.grossKopecks} commissionKopecks={task.commissionKopecks} netKopecks={task.netKopecks} />
                    </article>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </article>
  );
}
