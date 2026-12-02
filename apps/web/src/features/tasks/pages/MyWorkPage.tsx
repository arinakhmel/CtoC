import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiClientError } from '../../../lib/api';
import { formatDeadline, formatUah } from '../../../lib/money';
import type { PageConfig } from '../../../routes.config';
import { useMyWork } from '../queries/work';
import { PageTitle } from '../../../ui/PageTitle';
import { errorText } from '../../../lib/errorText';
import { useI18n, type MessageKey } from '../../../lib/i18n';

const messageFor = (code: string): string => errorText(code);

/** /me/work: US-22. «Мої активні завдання»: the tasks the student is the executor of, with status, price and deadline. */
export function MyWorkPage({ page }: { page: PageConfig }) {
  const navigate = useNavigate();
  const work = useMyWork();
  const { t } = useI18n();

  const errorCode = work.isError ? (work.error instanceof ApiClientError ? work.error.code : 'UNKNOWN_ERROR') : null;

  useEffect(() => {
    if (errorCode === 'AUTH_REQUIRED') navigate('/login', { replace: true });
  }, [errorCode, navigate]);

  return (
    <article aria-labelledby="page-title">
      <h1 id="page-title"><PageTitle page={page} /></h1>

      {errorCode && errorCode !== 'AUTH_REQUIRED' && (
        <p role="alert">
          {messageFor(errorCode)}{' '}
          {errorCode === 'STUDENT_NOT_VERIFIED' && <Link to="/me/verification">{t('common.verify')}</Link>}
          {errorCode === 'EMAIL_NOT_CONFIRMED' && <Link to="/confirm-email">{t('common.confirmEmail')}</Link>}
        </p>
      )}

      {work.isPending && <p role="status">{t('common.loading')}</p>}

      {work.isSuccess && work.data.length === 0 && (
        <p role="status">
          {t('myWork.empty')} <Link to="/feed">{t('myApps.find')}</Link>
        </p>
      )}

      {work.isSuccess && work.data.length > 0 && (
        <ul aria-label={t('myWork.list')}>
          {work.data.map((task) => (
            <li key={task.id}>
              <article aria-labelledby={`work-${task.id}`}>
                <h2 id={`work-${task.id}`}>
                  <Link to={`/work/${task.id}`}>{task.title}</Link>
                </h2>
                <p>
                  {t('common.status')} <strong className="status-pill" data-status={task.status}>{task.status ? t(`status.task.${task.status}` as MessageKey) : ''}</strong>
                </p>
                <p>{t('myWork.price', { price: formatUah(task.priceKopecks) })}</p>
                <p>
                  {t('task.deadline')} <time dateTime={task.deadlineAt}>{formatDeadline(task.deadlineAt)}</time>
                </p>
              </article>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}
