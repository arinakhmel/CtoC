import { MESSAGES_UK } from '@ctoc/shared';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiClientError } from '../../../lib/api';
import { useI18n, type MessageKey } from '../../../lib/i18n';
import { FilterTabs, useFilterTabs, type FilterTab } from '../../../ui/FilterTabs';
import { formatDeadline, formatUah } from '../../../lib/money';
import type { PageConfig } from '../../../routes.config';
import { useDeleteTask, useMyTasks, type MyTask } from '../queries/myTasks';
import { PageTitle } from '../../../ui/PageTitle';

const messageFor = (code: string): string =>
  code === 'NETWORK_ERROR' ? 'Немає зв’язку із сервером. Спробуйте ще раз.' : ((MESSAGES_UK as Record<string, string>)[code] ?? MESSAGES_UK.INTERNAL_ERROR);

/** The owner may delete a task only before an executor is chosen (INV-13, A-08): while it is on moderation or published. */
const DELETABLE = ['pending_moderation', 'published'];

/** The tabs of «Мої завдання»: the statuses grouped by what the customer has to do (domain-model.md §3). */
const TABS: FilterTab<MyTask>[] = [
  { id: 'all', label: 'filters.all', test: () => true },
  { id: 'waiting', label: 'filters.waiting', test: (task) => task.status === 'pending_moderation' || task.status === 'published' },
  { id: 'active', label: 'filters.active', test: (task) => ['in_progress', 'in_review', 'revision'].includes(task.status) },
  { id: 'finished', label: 'filters.finished', test: (task) => task.status === 'done' },
  { id: 'closed', label: 'filters.closed', test: (task) => task.status === 'rejected' || task.status === 'cancelled' },
];

/** One task of the list: its terms, its status, the number of applications of a published task, the way to manage it and the delete. */
function TaskItem({ task }: { task: MyTask }) {
  const [confirming, setConfirming] = useState(false);
  const remove = useDeleteTask();
  const deleteError = remove.error instanceof ApiClientError ? remove.error.code : remove.isError ? 'UNKNOWN_ERROR' : null;
  const { t } = useI18n();

  return (
    <li>
      <article aria-labelledby={`my-task-${task.id}`}>
        <div className="card-head">
          <h2 id={`my-task-${task.id}`}>{task.title}</h2>
          <p className="card-status">
            {t('common.status')} <strong className="status-pill" data-status={task.status}>{t(`status.task.${task.status}` as MessageKey)}</strong>
          </p>
        </div>
        <p className="card-meta-row">
          <span>{t('myTasks.price', { price: formatUah(task.priceKopecks) })}</span>
          <span>
            {t('myTasks.deadline')} <time dateTime={task.deadlineAt}>{formatDeadline(task.deadlineAt)}</time>
          </span>
          {task.status === 'published' && <span>{t('myTasks.applications', { count: task.applicationsCount })}</span>}
        </p>
        <div className="card-actions">
          <Link className="link-ghost link-ghost--sm" to={`/c/tasks/${task.id}`}>
            {t('myTasks.manage')}
          </Link>
        {DELETABLE.includes(task.status) && !confirming && (
          <button type="button" className="button-quiet" onClick={() => setConfirming(true)}>
            {t('myTasks.delete')}
          </button>
        )}
        </div>
        {DELETABLE.includes(task.status) && confirming && (
          <p role="group" aria-label={t('myTasks.deleteGroup', { title: task.title })}>
            {t('myTasks.deleteQuestion')}{' '}
            <button type="button" onClick={() => remove.mutate(task.id, { onSettled: () => setConfirming(false) })} disabled={remove.isPending}>
              {t('myTasks.deleteConfirm')}
            </button>{' '}
            <button type="button" onClick={() => setConfirming(false)} disabled={remove.isPending}>
              {t('myTasks.deleteKeep')}
            </button>
          </p>
        )}
        {deleteError && deleteError !== 'AUTH_REQUIRED' && <p role="alert">{messageFor(deleteError)}</p>}
      </article>
    </li>
  );
}

/** /c/tasks: US-50. «Мої завдання»: all tasks of the customer with status, price, deadline, the applications of a published one, delete, and the empty state. */
export function MyTasksPage({ page }: { page: PageConfig }) {
  const navigate = useNavigate();
  const tasks = useMyTasks();
  const { t } = useI18n();
  const all = tasks.data ?? [];
  const tabs = useFilterTabs(TABS, all);

  const errorCode = tasks.isError ? (tasks.error instanceof ApiClientError ? tasks.error.code : 'UNKNOWN_ERROR') : null;

  useEffect(() => {
    if (errorCode === 'AUTH_REQUIRED') navigate('/login', { replace: true });
  }, [errorCode, navigate]);

  return (
    <article aria-labelledby="page-title">
      <h1 id="page-title"><PageTitle page={page} /></h1>

      {errorCode && errorCode !== 'AUTH_REQUIRED' && (
        <p role="alert">
          {messageFor(errorCode)} {errorCode === 'EMAIL_NOT_CONFIRMED' && <Link to="/confirm-email">{t('common.confirmEmail')}</Link>}
        </p>
      )}

      {tasks.isPending && <p role="status">{t('common.loading')}</p>}

      {tasks.isSuccess && tasks.data.length === 0 && (
        <p role="status">
          {t('myTasks.empty')} <Link to="/c/tasks/new">{t('myTasks.create')}</Link>
        </p>
      )}

      {tasks.isSuccess && tasks.data.length > 0 && (
        <>
          <p>
            <Link to="/c/tasks/new">{t('myTasks.new')}</Link>
          </p>
          <FilterTabs tabs={TABS} items={all} value={tabs.value} onChange={tabs.setValue} />
          {tabs.visible.length === 0 ? (
            <p className="empty-filter">{t('filters.empty')}</p>
          ) : (
            <ul aria-label={t('myTasks.list')}>
              {tabs.visible.map((task) => (
                <TaskItem key={task.id} task={task} />
              ))}
            </ul>
          )}
        </>
      )}
    </article>
  );
}
