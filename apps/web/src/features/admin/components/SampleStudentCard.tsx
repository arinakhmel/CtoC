/**
 * /mod/verifications: what a valid student document looks like, so a moderator knows what to compare with. A drawn sample with
 * made-up data and a «ЗРАЗОК» stamp, not a copy of any real document. The checklist beside it is what the moderator verifies.
 */
import { useI18n } from '../../../lib/i18n';

export function SampleStudentCard() {
  const { t } = useI18n();
  return (
    <section className="sample-check" aria-labelledby="sample-title">
      <h2 id="sample-title">{t('modVer.sampleTitle')}</h2>
      <div className="sample-check__grid">
        <figure className="student-card" aria-label={t('modVer.sampleLabel')}>
          <div className="student-card__top">
            <span className="student-card__org">{t('modVer.cardOrg')}</span>
            <span className="student-card__uni">{t('modVer.cardUni')}</span>
          </div>
          <div className="student-card__body">
            <div className="student-card__photo" aria-hidden="true">
              <svg viewBox="0 0 48 56" width="48" height="56">
                <circle cx="24" cy="19" r="10" fill="currentColor" opacity="0.55" />
                <path d="M6 54c2-12 10-18 18-18s16 6 18 18z" fill="currentColor" opacity="0.55" />
              </svg>
            </div>
            <dl className="student-card__fields">
              <div>
                <dt>{t('modVer.cardName')}</dt>
                <dd>{t('modVer.cardNameValue')}</dd>
              </div>
              <div>
                <dt>{t('modVer.cardFaculty')}</dt>
                <dd>{t('modVer.cardFacultyValue')}</dd>
              </div>
              <div>
                <dt>{t('modVer.cardForm')}</dt>
                <dd>{t('modVer.cardFormValue')}</dd>
              </div>
              <div>
                <dt>{t('modVer.cardValid')}</dt>
                <dd>30.06.2027</dd>
              </div>
            </dl>
          </div>
          <div className="student-card__bottom">
            <span>№ 00000000</span>
            <span className="student-card__stamp">{t('modVer.cardStamp')}</span>
          </div>
          <figcaption className="visually-hidden">{t('modVer.cardCaption')}</figcaption>
        </figure>
        <ol className="sample-check__list">
          <li>{t('modVer.check1')}</li>
          <li>{t('modVer.check2')}</li>
          <li>{t('modVer.check3')}</li>
          <li>{t('modVer.check4')}</li>
          <li>{t('modVer.check5')}</li>
        </ol>
      </div>
    </section>
  );
}
