import { formatCommission } from '@ctoc/shared';
import { errorText } from '../../../lib/errorText';
import { useI18n } from '../../../lib/i18n';
import { ApiClientError } from '../../../lib/api';
import type { PageConfig } from '../../../routes.config';
import { usePublicSettings } from '../queries/settings';
import { PageTitle } from '../../../ui/PageTitle';

/**
 * /terms: US-03 sc.1, sc.3. The commission of the platform as digits, for a visitor who has no account. Nothing is shown in its
 * place while the rate is unknown: a guessed number would be worse than an error (sc.2 treats a missing commission as a defect).
 */
export function TermsPage({ page }: { page: PageConfig }) {
  const { t } = useI18n();
  const settings = usePublicSettings();
  const code = settings.error instanceof ApiClientError ? settings.error.code : 'UNKNOWN_ERROR';

  return (
    <article aria-labelledby="page-title">
      <h1 id="page-title"><PageTitle page={page} /></h1>

      <section aria-labelledby="commission-title">
        <h2 id="commission-title">{t('terms.commissionTitle')}</h2>
        {settings.isPending && <p role="status">{t('common.loading')}</p>}
        {settings.isSuccess && (
          <p>
            {t('terms.before')} <strong className="commission-value">{formatCommission(settings.data.commissionBp)}</strong> {t('terms.after')}
          </p>
        )}
        {settings.isError && (
          <>
            <p role="alert">{errorText(code === 'NETWORK_ERROR' ? code : 'INTERNAL_ERROR')}</p>
            <button type="button" onClick={() => void settings.refetch()} disabled={settings.isFetching}>
              {t('terms.retry')}
            </button>
          </>
        )}
      </section>
    </article>
  );
}
