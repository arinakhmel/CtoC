import { Link } from 'react-router-dom';
import type { PageConfig } from '../../../routes.config';
import { PageTitle } from '../../../ui/PageTitle';
import { useI18n } from '../../../lib/i18n';

/**
 * /resume-info: US-05. A public page (no sign-in) that explains, before registration, how the experience record of the résumé is
 * confirmed: the platform creates it by itself when a customer accepts the result, and a student can neither add nor edit one (BR-60,
 * BR-62), so the text never says that a user adds projects. The example (sc.3) is an illustration with an invented task, not data.
 * W-17 (decided): sc.2 is a content check, tested as «the text has no such claim».
 */
export function ResumeInfoPage({ page }: { page: PageConfig }) {
  const { t } = useI18n();
  return (
    <article aria-labelledby="page-title" className="resume-info">
      <h1 id="page-title"><PageTitle page={page} /></h1>
      <p>{t('resume.intro')}</p>

      <section aria-labelledby="how-title">
        <h2 id="how-title">{t('resume.howTitle')}</h2>
        <ol>
          <li>{t('resume.how1')}</li>
          <li>{t('resume.how2')}</li>
          <li>{t('resume.how3')}</li>
        </ol>
      </section>

      <section aria-labelledby="verified-title">
        <h2 id="verified-title">{t('resume.trustTitle')}</h2>
        <ul>
          <li>{t('resume.trust1', { label: t('experience.confirmed') })}</li>
          <li>{t('resume.trust2')}</li>
          <li>{t('resume.trust3')}</li>
        </ul>
      </section>

      <section aria-labelledby="example-title">
        <h2 id="example-title">{t('resume.exampleTitle')}</h2>
        <ul aria-label={t('resume.exampleList')} className="experience-list">
          <li>
            <article aria-labelledby="example-record-title">
              <h3 id="example-record-title">{t('resume.exampleTask')}</h3>
              <p className="badge badge-verified">{t('experience.confirmed')}</p>
              <p className="bio">{t('resume.exampleText')}</p>
              <p>
                {t('experience.doneAt')} <time dateTime="2026-03-14">14.03.2026</time>
              </p>
            </article>
          </li>
        </ul>
        <p>{t('resume.exampleNote')}</p>
      </section>

      <p>
        <Link to="/register">{t('register.submit')}</Link>
      </p>
    </article>
  );
}
