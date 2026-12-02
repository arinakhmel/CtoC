import { useI18n } from '../../../lib/i18n';
import { formatUah } from '../../../lib/money';

interface PayoutBreakdownProps {
  grossKopecks: number;
  commissionKopecks: number;
  netKopecks: number;
}

/**
 * US-35. «Загальна сума / Комісія платформи / До отримання» of one paid task. The three amounts are the snapshot of the task
 * (A-07) and are never calculated here; each goes through the one formatter of kopecks. The rows are the `price-block` rows of
 * US-15, which stack on a narrow screen, so none of the three needs a sideways scroll. Used on `/me/finance` and on the card
 * of a done task (`/work/:taskId`).
 */
export function PayoutBreakdown({ grossKopecks, commissionKopecks, netKopecks }: PayoutBreakdownProps) {
  const { t } = useI18n();
  return (
    <dl className="price-block">
      <div className="price-block__row">
        <dt>{t('finance.gross')}</dt>
        <dd>
          <strong>{formatUah(grossKopecks)}</strong>
        </dd>
      </div>
      <div className="price-block__row">
        <dt>{t('finance.commission')}</dt>
        <dd>
          <strong>{formatUah(commissionKopecks)}</strong>
        </dd>
      </div>
      <div className="price-block__row price-block__row--net">
        <dt>{t('finance.net')}</dt>
        <dd>
          <strong>{formatUah(netKopecks)}</strong>
        </dd>
      </div>
    </dl>
  );
}
