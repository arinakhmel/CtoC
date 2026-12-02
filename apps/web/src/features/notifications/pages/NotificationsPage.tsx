import {
  applicationReceivedPayloadSchema,
  executorSelectedPayloadSchema,
  messageReceivedPayloadSchema,
  taskPublishedPayloadSchema,
  taskRejectedPayloadSchema,
  resultAcceptedPayloadSchema,
  resultReturnedPayloadSchema,
  resultSubmittedPayloadSchema,
} from '@ctoc/shared';
import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiClientError } from '../../../lib/api';
import { useI18n } from '../../../lib/i18n';
import { FilterTabs, useFilterTabs, type FilterTab } from '../../../ui/FilterTabs';
import { formatDeadline } from '../../../lib/money';
import type { PageConfig } from '../../../routes.config';
import { useMarkRead, useNotifications, type AppNotification } from '../queries/notifications';
import { PageTitle } from '../../../ui/PageTitle';
import { errorText } from '../../../lib/errorText';

const messageFor = (code: string): string => errorText(code);

/**
 * Where a notification leads. «Вас обрано виконавцем» goes to the executor's card of the task (`/work/:id`); «Студент надіслав
 * результат…» goes to the customer's card (`/c/tasks/:id`, US-48). The payload is checked, it is data from the server.
 */
const linkOf = (notification: AppNotification): string | null => {
  if (notification.type === 'executor_selected') {
    const parsed = executorSelectedPayloadSchema.safeParse(notification.payload);
    return parsed.success ? `/work/${parsed.data.taskId}` : null;
  }
  if (notification.type === 'application_received') {
    // US-47: «Новий відгук на завдання…» goes to the customer's card, where the candidates are listed (US-24).
    const parsed = applicationReceivedPayloadSchema.safeParse(notification.payload);
    return parsed.success ? `/c/tasks/${parsed.data.taskId}` : null;
  }
  if (notification.type === 'result_submitted') {
    const parsed = resultSubmittedPayloadSchema.safeParse(notification.payload);
    return parsed.success ? `/c/tasks/${parsed.data.taskId}` : null;
  }
  if (notification.type === 'message_received') {
    // A new chat message: the chat is on the customer's card for the customer and on the workspace for the executor.
    const parsed = messageReceivedPayloadSchema.safeParse(notification.payload);
    if (!parsed.success) return null;
    return parsed.data.forCustomer ? `/c/tasks/${parsed.data.taskId}` : `/work/${parsed.data.taskId}`;
  }
  if (notification.type === 'result_returned') {
    // US-33: «Замовник повернув результат…» goes to the executor's card, where the comment of the customer is shown.
    const parsed = resultReturnedPayloadSchema.safeParse(notification.payload);
    return parsed.success ? `/work/${parsed.data.taskId}` : null;
  }
  if (notification.type === 'result_accepted') {
    // US-30: «Ваш результат прийнято…» goes to the executor's card, which still reads a task that is `done`.
    const parsed = resultAcceptedPayloadSchema.safeParse(notification.payload);
    return parsed.success ? `/work/${parsed.data.taskId}` : null;
  }
  // US-40, US-49: the customer's notice of the moderator's decision goes to the card of the task (`/c/tasks/:id`).
  if (notification.type === 'task_published' || notification.type === 'task_rejected') {
    const parsed = (notification.type === 'task_published' ? taskPublishedPayloadSchema : taskRejectedPayloadSchema).safeParse(notification.payload);
    return parsed.success ? `/c/tasks/${parsed.data.taskId}` : null;
  }
  // US-39: the student reads the result of the document check on the verification page (the reason is already in the text).
  if (notification.type === 'verification_rejected' || notification.type === 'verification_approved') return '/me/verification';
  return null;
};

/** Read or not: the only thing the user sorts notifications by. Old ones stay listed under «Прочитані» (US-21 sc.3). */
const TABS: FilterTab<AppNotification>[] = [
  { id: 'all', label: 'filters.all', test: () => true },
  { id: 'unread', label: 'filters.unread', test: (n) => !n.read },
  { id: 'read', label: 'filters.read', test: (n) => n.read },
];

/** /notifications: US-21. The notification centre. Unread ones are marked and can be marked as read; old ones stay listed (sc.3). */
export function NotificationsPage({ page }: { page: PageConfig }) {
  const navigate = useNavigate();
  const notifications = useNotifications();
  const markRead = useMarkRead();
  const { t } = useI18n();
  const all = notifications.data ?? [];
  const tabs = useFilterTabs(TABS, all);

  const errorCode = notifications.isError ? (notifications.error instanceof ApiClientError ? notifications.error.code : 'UNKNOWN_ERROR') : null;
  const markError = markRead.isError ? (markRead.error instanceof ApiClientError ? markRead.error.code : 'UNKNOWN_ERROR') : null;

  useEffect(() => {
    if (errorCode === 'AUTH_REQUIRED' || markError === 'AUTH_REQUIRED') navigate('/login', { replace: true });
  }, [errorCode, markError, navigate]);

  const shownError = [errorCode, markError].find((code) => code && code !== 'AUTH_REQUIRED');

  return (
    <article aria-labelledby="page-title">
      <h1 id="page-title"><PageTitle page={page} /></h1>

      {shownError && <p role="alert">{messageFor(shownError)}</p>}

      {notifications.isPending && <p role="status">{t('common.loading')}</p>}

      {notifications.isSuccess && notifications.data.length === 0 && <p role="status">{t('notif.empty')}</p>}

      {notifications.isSuccess && notifications.data.length > 0 && (
        <FilterTabs tabs={TABS} items={all} value={tabs.value} onChange={tabs.setValue} />
      )}
      {notifications.isSuccess && notifications.data.length > 0 && tabs.visible.length === 0 && <p className="empty-filter">{t('filters.empty')}</p>}

      {tabs.visible.length > 0 && (
        <ul aria-label={t('notif.list')}>
          {tabs.visible.map((notification) => (
            <li key={notification.id}>
              <article aria-label={notification.text}>
                <p className="notice-text">
                  {!notification.read && <strong className="tag-new">{t('notif.new')}</strong>}
                  {notification.text}
                </p>
                <p className="card-meta">
                  <time dateTime={notification.createdAt}>{formatDeadline(notification.createdAt)}</time>
                </p>
                <div className="card-actions">
                  {linkOf(notification) && (
                    <Link className="link-ghost link-ghost--sm" to={linkOf(notification)!}>
                      {t(notification.type.startsWith('verification_') ? 'notif.openVerification' : 'notif.openTask')}
                    </Link>
                  )}
                  {!notification.read && (
                    <button type="button" className="button-quiet" disabled={markRead.isPending} onClick={() => markRead.mutate(notification.id)}>
                      {t('notif.markRead')}
                    </button>
                  )}
                </div>
              </article>
            </li>
          ))}
        </ul>
      )}
      <p>
        <Link to="/feed">{t('notif.toTasks')}</Link>
      </p>
    </article>
  );
}
