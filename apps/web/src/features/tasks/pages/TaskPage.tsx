import { useEffect } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiClientError } from '../../../lib/api';
import { ApplyButton } from '../../applications/components/ApplyButton';
import { formatDeadline } from '../../../lib/money';
import type { PageConfig } from '../../../routes.config';
import { PriceBlock } from '../components/PriceBlock';
import { TaskPhoto } from '../components/TaskPhoto';
import { useTask } from '../queries/task';
import { PageTitle } from '../../../ui/PageTitle';
import { errorText } from '../../../lib/errorText';
import { useI18n } from '../../../lib/i18n';

const messageFor = (code: string): string => errorText(code);

/** /tasks/:id: US-13. The price is a fixed amount set by the customer. There is no field or button to offer another one. */
export function TaskPage({ page }: { page: PageConfig }) {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const task = useTask(id);
  const { t } = useI18n();

  const errorCode = task.isError ? (task.error instanceof ApiClientError ? task.error.code : 'UNKNOWN_ERROR') : null;

  useEffect(() => {
    if (errorCode === 'AUTH_REQUIRED') navigate('/login', { replace: true });
  }, [errorCode, navigate]);

  return (
    <article aria-labelledby="page-title">
      <h1 id="page-title"><PageTitle page={page} /></h1>

      {errorCode && errorCode !== 'AUTH_REQUIRED' && (
        <p role="alert">
          {messageFor(errorCode)}{' '}
          {errorCode === 'EMAIL_NOT_CONFIRMED' && <Link to="/confirm-email">{t('common.confirmEmail')}</Link>}
        </p>
      )}

      {task.isPending && <p role="status">{t('common.loading')}</p>}

      {/* A failed refetch (for example the task was taken, 404) must not leave stale details on screen. */}
      {task.data && !task.isError && (
        <>
          <h2>{task.data.title}</h2>
          <p>{task.data.description}</p>
          {/* No photo, no section: not even a heading or a placeholder (api.md §4.13). */}
          {task.data.photo && <TaskPhoto photo={task.data.photo} title={task.data.title} />}
          <PriceBlock priceKopecks={task.data.priceKopecks} netKopecks={task.data.netKopecks} grossLabel={t('task.fixedPrice')} />
          <p>
            {t('task.deadline')} <time dateTime={task.data.deadlineAt}>{formatDeadline(task.data.deadlineAt)}</time>
          </p>
          {/* Only the executor's view carries `status` (api.md §4.13a): an assigned task cannot be applied to. */}
          {task.data.status === undefined && <ApplyButton taskId={task.data.id} />}
        </>
      )}

      <p>
        <Link to="/feed">{t('task.toFeed')}</Link>
      </p>
    </article>
  );
}
