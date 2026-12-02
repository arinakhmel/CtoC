import { LIMITS, MESSAGES_UK, skillSchema } from '@ctoc/shared';
import { useEffect, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiClientError } from '../../../lib/api';
import { useI18n } from '../../../lib/i18n';
import type { PageConfig } from '../../../routes.config';
import { BioForm } from '../components/BioForm';
import { ExperienceList, type ExperienceRecord } from '../../experience/components/ExperienceList';
import { getMyProfile, saveSkills, suggestSkills } from '../queries/skills';
import { PageTitle } from '../../../ui/PageTitle';

const messageFor = (code: string): string =>
  code === 'NETWORK_ERROR' ? 'Немає зв’язку із сервером. Спробуйте ще раз.' : ((MESSAGES_UK as Record<string, string>)[code] ?? MESSAGES_UK.INTERNAL_ERROR);

const codeOf = (error: unknown): string => (error instanceof ApiClientError ? error.code : 'UNKNOWN_ERROR');

/** /me/profile: US-10. A student edits the skills of the public profile. Bio comes with US-11. */
export function MyProfilePage({ page }: { page: PageConfig }) {
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [userId, setUserId] = useState('');
  const [verified, setVerified] = useState(false);
  const [skills, setSkills] = useState<string[]>([]);
  const [bio, setBio] = useState('');
  const [experience, setExperience] = useState<ExperienceRecord[]>([]);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [input, setInput] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const { t } = useI18n();

  useEffect(() => {
    let active = true;
    getMyProfile().then(
      (mine) => {
        if (!active) return;
        setUserId(mine.userId);
        setVerified(mine.verified);
        setSkills(mine.skills);
        setBio(mine.bio);
        setExperience(mine.experience);
        setLoaded(true);
        suggestSkills().then(
          (result) => active && setSuggestions(result.skills),
          () => undefined, // suggestions are optional
        );
      },
      (error: unknown) => {
        if (!active) return;
        setLoadError(messageFor(codeOf(error)));
        setLoaded(true);
      },
    );
    return () => {
      active = false;
    };
  }, []);

  const changed = (next: string[]) => {
    setSkills(next);
    setSaved(false);
    setFormError(null);
  };

  /** The same rules as the server (shared): not empty, at most 40 characters, at most 20 skills, no duplicates. */
  const addSkill = (value: string = input) => {
    setFieldError(null);
    const parsed = skillSchema.safeParse(value);
    if (!parsed.success) {
      setFieldError(messageFor(parsed.error.issues[0]?.message ?? 'VALIDATION_FAILED'));
      return;
    }
    const name = parsed.data;
    if (skills.some((skill) => skill.toLowerCase() === name.toLowerCase())) {
      setInput('');
      return;
    }
    if (skills.length >= LIMITS.skillsMax) {
      setFieldError(messageFor('SKILLS_LIMIT'));
      return;
    }
    changed([...skills, name]);
    setInput('');
  };

  // The catalogue as tags under the field: what is not added yet, filtered by what is typed, the first 12.
  const typed = input.trim().toLowerCase();
  const offered = suggestions
    .filter((name) => !skills.some((skill) => skill.toLowerCase() === name.toLowerCase()))
    .filter((name) => typed === '' || name.toLowerCase().includes(typed))
    .slice(0, 12);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault(); // Enter adds the skill, it does not save the form
      addSkill();
    }
  };

  const onSave = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      const result = await saveSkills(skills);
      setSkills(result.skills);
      setSaved(true);
    } catch (error) {
      setFormError(messageFor(codeOf(error)));
    } finally {
      setSaving(false);
    }
  };

  return (
    <article aria-labelledby="page-title">
      <h1 id="page-title"><PageTitle page={page} /></h1>
      {/* INV-03: the badge follows studentVerifiedAt only (the profile body's `verified`), never the role. */}
      {verified && <p className="badge badge-verified">{t('profile.verified')}</p>}

      {loadError && (
        <p role="alert">
          {loadError} <Link to="/login">{t('profile.login')}</Link>
        </p>
      )}

      {loaded && !loadError && (
        <>
        <form onSubmit={onSave} noValidate aria-label={t('profile.skillsForm')}>
          <p className="field-row">
            <label htmlFor="skill">{t('profile.skill')}</label>
            <input
              id="skill"
              autoComplete="off"
              placeholder={t('profile.skillPlaceholder')}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={onKeyDown}
              aria-describedby="skill-error"
              aria-invalid={fieldError !== null}
            />
            <button type="button" onClick={() => addSkill()}>
              {t('profile.add')}
            </button>
          </p>
          <p id="skill-error" role="alert">
            {fieldError}
          </p>
          {offered.length > 0 && (
            <div className="skill-suggestions" role="group" aria-label={t('profile.suggestions')}>
              {offered.map((name) => (
                <button key={name} type="button" aria-label={t('profile.addSkill', { name })} onClick={() => addSkill(name)}>
                  + {name}
                </button>
              ))}
            </div>
          )}

          <ul className="chips" aria-label={t('profile.yourSkills')}>
            {skills.map((name) => (
              <li key={name.toLowerCase()}>
                {name}{' '}
                <button type="button" onClick={() => changed(skills.filter((skill) => skill !== name))} aria-label={t('profile.removeSkill', { name })}>
                  {t('profile.remove')}
                </button>
              </li>
            ))}
          </ul>
          <p>
            {t('profile.count', { count: skills.length, max: LIMITS.skillsMax })}
          </p>

          {formError && <p role="alert">{formError}</p>}
          <button type="submit" disabled={saving}>
            {t('profile.saveChanges')}
          </button>
          {saved && (
            <p role="status">
              {t('common.saved')} <Link to={`/u/${userId}`}>{t('profile.myPublic')}</Link>
            </p>
          )}
        </form>
        <BioForm initialBio={bio} />
        {/* US-37, US-38: read only. Records are added by the platform when a customer accepts a result; there is no form for them. */}
        <ExperienceList
          records={experience}
          emptyText={t('experience.emptyOwn')}
        />
        {/* US-38: the verified records are meant to be shown to customers and employers, so the public page is always one link away. */}
        <p>
          <Link to={`/u/${userId}`}>{t('profile.asCustomersSee')}</Link> ·{' '}
          <Link to="/resume-info">{t('profile.markMeaning')}</Link>
        </p>
        </>
      )}

      <p>
        <Link to="/">{t('common.home')}</Link>
      </p>
    </article>
  );
}
