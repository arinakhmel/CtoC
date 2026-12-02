import { Link } from 'react-router-dom';
import type { PageConfig } from '../../../routes.config';
import { PageTitle } from '../../../ui/PageTitle';
import { useI18n, type MessageKey } from '../../../lib/i18n';

/** The stages of a deal in the order they happen (US-04 sc.1). Each one is a block of the list; the CSS puts them in one column on a phone (sc.3). */
const STAGES = [
  { id: 'reserve', title: 'safety.reserveTitle', text: 'safety.reserveText' },
  { id: 'work', title: 'safety.workTitle', text: 'safety.workText' },
  { id: 'review', title: 'safety.reviewTitle', text: 'safety.reviewText' },
  { id: 'payout', title: 'safety.payoutTitle', text: 'safety.payoutText' },
] as const satisfies readonly { id: string; title: MessageKey; text: MessageKey }[];

/**
 * /payment-safety: US-04. A public page (no sign-in) that explains the whole safe deal before registration: the customer reserves the
 * money, the student works, the customer checks the result, the student is paid to a card. The commission is not repeated here: its
 * value is on /terms (US-03), so it is written once. The note on the MVP is the honest part (OQ-48): the money is simulated.
 */
export function PaymentSafetyPage({ page }: { page: PageConfig }) {
  const { t } = useI18n();
  return (
    <article aria-labelledby="page-title" className="payment-safety">
      <h1 id="page-title"><PageTitle page={page} /></h1>
      <p>{t('safety.intro')}</p>

      <section aria-labelledby="stages-title">
        <h2 id="stages-title">{t('safety.stagesTitle')}</h2>
        <ol className="payment-stages">
          {STAGES.map((stage) => (
            <li key={stage.id}>
              <h3>{t(stage.title)}</h3>
              <p>{t(stage.text)}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="guarantees-title">
        <h2 id="guarantees-title">{t('safety.guaranteesTitle')}</h2>
        <ul>
          <li>{t('safety.g1')}</li>
          <li>{t('safety.g2')}</li>
        </ul>
        <p>
          {t('safety.commission')} <Link to="/terms">{t('safety.commissionLink')}</Link>.
        </p>
      </section>

      <section aria-labelledby="demo-title">
        <h2 id="demo-title">{t('safety.demoTitle')}</h2>
        <p>{t('safety.demoText')}</p>
      </section>
    </article>
  );
}
