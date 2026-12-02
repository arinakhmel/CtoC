import type { TeamLoginAccount } from '@ctoc/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiFetch, apiPost, ApiClientError } from '../../../lib/api';
import { markLoggedIn } from '../../../lib/queryClient';
import type { SessionUser } from '../queries/login';
import { ME_KEY } from '../queries/session';
import './TeamLogin.css';
import { useI18n, type MessageKey } from '../../../lib/i18n';

const HOME_BY_ROLE: Record<SessionUser['user']['role'], string> = { student: '/feed', customer: '/c/tasks', moderator: '/mod/verifications' };

const ACCOUNTS: { id: TeamLoginAccount; label: MessageKey; hint: MessageKey }[] = [
  { id: 'student', label: 'team.student', hint: 'team.studentHint' },
  { id: 'customer', label: 'team.customer', hint: 'team.customerHint' },
  { id: 'moderator', label: 'team.moderator', hint: 'team.moderatorHint' },
];

const errorKey = (error: unknown): MessageKey => {
  if (!(error instanceof ApiClientError)) return 'team.errUnknown';
  if (error.code === 'INVALID_CREDENTIALS') return 'team.errCode';
  if (error.code === 'RATE_LIMITED') return 'team.errRate';
  if (error.code === 'NOT_FOUND') return 'team.errAccount';
  if (error.code === 'NETWORK_ERROR') return 'team.errNetwork';
  return 'team.errUnknown';
};

/**
 * ADR-0010: «Для команди». A «?» under the login form, shown only when the server has a team code. The code is checked by the
 * server (it is never in this code); after a right code the three demo accounts open with one tap.
 */
export function TeamLogin() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const status = useQuery({
    queryKey: ['team-login'],
    queryFn: () => apiFetch<{ enabled?: boolean }>('/auth/team-login'),
    meta: { silent: true },
    retry: false,
  });
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  if (status.data?.enabled !== true) return null;

  const check = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await apiPost<void>('/auth/team-login/check', { code });
      setAccepted(true);
    } catch (failure) {
      setError(errorKey(failure));
    } finally {
      setBusy(false);
    }
  };

  const enter = async (account: TeamLoginAccount) => {
    setError(null);
    setBusy(true);
    try {
      const { user } = await apiPost<SessionUser>('/auth/team-login', { code, account });
      markLoggedIn(queryClient);
      await queryClient.invalidateQueries({ queryKey: ME_KEY });
      navigate(HOME_BY_ROLE[user.role]);
    } catch (failure) {
      setError(errorKey(failure));
      setBusy(false);
    }
  };

  return (
    <section className="team-login" aria-labelledby="team-login-title">
      <button type="button" className="team-login__toggle" aria-expanded={open} aria-controls="team-login-body" onClick={() => setOpen((value) => !value)}>
        <span className="team-login__q" aria-hidden="true">
          ?
        </span>
        <span id="team-login-title">{t('team.title')}</span>
      </button>
      {open && (
        <div id="team-login-body" className="team-login__body">
          {!accepted ? (
            <form onSubmit={check} aria-label={t('team.code')} className="team-login__form">
              <label htmlFor="team-code">{t('team.code')}</label>
              <span className="team-login__row">
                <input id="team-code" type="password" inputMode="numeric" autoComplete="off" value={code} onChange={(event) => setCode(event.target.value)} />
                <button type="submit" disabled={busy || code.trim() === ''}>
                  {t('team.open')}
                </button>
              </span>
            </form>
          ) : (
            <div className="team-login__accounts" role="group" aria-label={t('team.accounts')}>
              {ACCOUNTS.map((account) => (
                <button key={account.id} type="button" disabled={busy} onClick={() => enter(account.id)}>
                  <strong>{t(account.label)}</strong>
                  <span>{t(account.hint)}</span>
                </button>
              ))}
            </div>
          )}
          {error && <p role="alert">{t(error)}</p>}
        </div>
      )}
    </section>
  );
}
