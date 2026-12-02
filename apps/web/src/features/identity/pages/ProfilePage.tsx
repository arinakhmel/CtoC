import { MESSAGES_UK } from '@ctoc/shared';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiClientError } from '../../../lib/api';
import { useI18n, type MessageKey } from '../../../lib/i18n';
import type { PageConfig } from '../../../routes.config';
import { ExperienceList } from '../../experience/components/ExperienceList';
import { getProfile, type PublicProfile } from '../queries/profile';

type State = { kind: 'loading' } | { kind: 'ready'; profile: PublicProfile['profile'] } | { kind: 'failed'; message: MessageKey | 'INTERNAL_ERROR' };

/** /u/:userId: the public student profile: the badge (US-09), skills (US-10), bio (US-11) and the confirmed experience (US-37, US-38). */
export function ProfilePage({ page }: { page: PageConfig }) {
  const { userId = '' } = useParams();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const { t } = useI18n();
  const failedText = (key: MessageKey | 'INTERNAL_ERROR') => (key === 'INTERNAL_ERROR' ? MESSAGES_UK.INTERNAL_ERROR : t(key));

  useEffect(() => {
    let active = true;
    setState({ kind: 'loading' });
    getProfile(userId).then(
      (result) => active && setState({ kind: 'ready', profile: result.profile }),
      (error: unknown) => {
        if (!active) return;
        const notFound = error instanceof ApiClientError && error.code === 'NOT_FOUND';
        setState({
          kind: 'failed',
          message: notFound ? 'profile.notFound' : error instanceof ApiClientError && error.code === 'NETWORK_ERROR' ? 'common.network' : 'INTERNAL_ERROR',
        });
      },
    );
    return () => {
      active = false;
    };
  }, [userId]);

  if (state.kind === 'ready') {
    return (
      <article aria-labelledby="profile-name">
        <header>
          <span className="avatar" aria-hidden="true">
            {[...state.profile.displayName][0]}
          </span>
          <div>
            <h1 id="profile-name">{state.profile.displayName}</h1>
            {state.profile.verified && <p className="badge badge-verified">{t('profile.verified')}</p>}
          </div>
        </header>
        {state.profile.bio !== '' && (
          <section aria-labelledby="bio-title">
            <h2 id="bio-title">{t('profile.about')}</h2>
            <p className="bio">{state.profile.bio}</p>
          </section>
        )}
        {state.profile.skills.length > 0 && (
          <section aria-labelledby="skills-title">
            <h2 id="skills-title">{t('profile.skills')}</h2>
            <ul className="chips">
              {state.profile.skills.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          </section>
        )}
        <ExperienceList
          records={state.profile.experience ?? []}
          emptyText={t('experience.emptyPublic')}
        />
        <p>
          <Link to="/">{t('common.home')}</Link>
        </p>
      </article>
    );
  }

  return (
    <article aria-labelledby="page-title">
      <h1 id="page-title">{state.kind === 'failed' ? failedText(state.message) : page.title}</h1>
      {state.kind === 'loading' && <p role="status">{t('common.loading')}</p>}
      <p>
        <Link to="/">{t('common.home')}</Link>
      </p>
    </article>
  );
}
