import { useI18n, type MessageKey } from '../../../lib/i18n';
import { formatDate, formatUah } from '../../../lib/money';
import type { MyWithdrawal } from '../queries/withdrawals';

/** US-36. The student's withdrawal requests, newest first: amount, the last four digits of the card, status and, if refused, why. */
export function WithdrawalList({ withdrawals }: { withdrawals: MyWithdrawal[] }) {
  const { t } = useI18n();
  return (
    <section aria-labelledby="withdrawals-title">
      <h2 id="withdrawals-title">{t('withdraw.myTitle')}</h2>
      {withdrawals.length === 0 ? (
        <p>{t('withdraw.none')}</p>
      ) : (
        <ul aria-label={t('withdraw.myTitle')} className="finance-list">
          {withdrawals.map((withdrawal) => (
            <li key={withdrawal.id}>
              <p>
                <strong>{formatUah(withdrawal.amountKopecks)}</strong> {t('withdraw.toCard', { last4: withdrawal.cardLast4 })}
              </p>
              <p>
                {t('common.status')} <strong className="status-pill" data-status={withdrawal.status}>{t(`status.withdrawal.${withdrawal.status}` as MessageKey)}</strong>, <time dateTime={withdrawal.createdAt}>{formatDate(withdrawal.createdAt)}</time>
              </p>
              {withdrawal.status === 'rejected' && withdrawal.reason && <p>{t('withdraw.refused', { reason: withdrawal.reason })}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
