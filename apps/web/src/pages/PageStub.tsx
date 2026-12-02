import { Link } from 'react-router-dom';
import { storiesUrl } from '../lib/docs';
import type { PageConfig } from '../routes.config';
import { PageTitle } from '../ui/PageTitle';
import { useI18n } from '../lib/i18n';

/** Placeholder for a page that is not built yet: its title, a short note, the stories it will implement and the way home. */
export function PageStub({ page }: { page: PageConfig }) {
  const { t } = useI18n();
  return (
    <article aria-labelledby="page-title" className="page-stub">
      <h1 id="page-title">
        <PageTitle page={page} />
      </h1>
      <p className="page-lead">{t('stub.lead')}</p>
      <section aria-labelledby="stories-title">
        <h2 id="stories-title">{t('stub.whatTitle')}</h2>
        {page.stories.length > 0 ? (
          <ul className="story-tags">
            {page.stories.map((id) => (
              <li key={id}>
                <a href={storiesUrl()} target="_blank" rel="noreferrer">
                  {id}
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p>{t('stub.noStories')}</p>
        )}
      </section>
      <p>
        <Link to="/">{t('stub.home')}</Link>
      </p>
    </article>
  );
}
