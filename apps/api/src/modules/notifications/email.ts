import { getMailer, type Email } from '../../platform/ports/mailer';
import { applicationReceivedText, messageReceivedText, resultSubmittedText, taskPublishedText, taskRejectedText } from './domain';
import { findEmailOfUser } from './repo';

/**
 * Emails to the owner of a task (US-47, US-48, US-49), next to the in-app notifications that stay as they are (api.md §4.3b, OQ-51).
 * Every function is called by the service AFTER the transaction that caused the event has committed, once per successful event.
 * A refused or duplicate action never reaches them. A delivery error is logged and swallowed: the saved action and the in-app
 * notification are already committed and must not be undone or reported as a failure.
 */

const appUrl = () => (process.env.APP_URL ?? 'http://localhost:5173').replace(/\/+$/, '');

/** The customer's page of the task: the candidates (US-47), the result review (US-48) and the status with the reason (US-49). */
const taskLink = (taskId: string) => `${appUrl()}/c/tasks/${encodeURIComponent(taskId)}`;

/** A subject is one line, whatever the title holds. */
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

async function deliver(ownerId: string, build: (to: string) => Email, what: string): Promise<void> {
  try {
    const to = await findEmailOfUser(ownerId);
    if (!to) return;
    await getMailer().send(build(to));
  } catch (error) {
    // Never log the address or the text: only the kind of email and the reason of the failure.
    console.error(`${what} email was not sent`, error instanceof Error ? error.message : error);
  }
}

type TaskRef = { id: string; title: string };

/** US-47. A student applied: the title and the link to the candidate list. */
export const emailApplicationReceived = (ownerId: string, task: TaskRef): Promise<void> =>
  deliver(
    ownerId,
    (to) => {
      const link = taskLink(task.id);
      return {
        to,
        subject: oneLine(applicationReceivedText(task.title)),
        text: `Студент подав відгук на ваше завдання «${task.title}».\n\nПереглянути кандидатів: ${link}`,
        link,
      };
    },
    'Application',
  );

/** US-48. Each submitted version, also after a revision: a link to the task page, where the result is reviewed. */
export const emailResultSubmitted = (ownerId: string, task: TaskRef): Promise<void> =>
  deliver(
    ownerId,
    (to) => {
      const link = taskLink(task.id);
      return {
        to,
        subject: oneLine(resultSubmittedText(task.title)),
        text: `Студент надіслав результат за завданням «${task.title}» на перевірку.\n\nПрийняти його або повернути на доопрацювання можна на сторінці завдання: ${link}`,
        link,
      };
    },
    'Result',
  );

/** A new chat message, for either participant: the link leads to the card of the task that holds the chat. The text of the message is not sent. */
export const emailMessageReceived = (recipientId: string, task: TaskRef, forCustomer: boolean): Promise<void> =>
  deliver(
    recipientId,
    (to) => {
      const link = forCustomer ? taskLink(task.id) : `${appUrl()}/work/${encodeURIComponent(task.id)}`;
      return {
        to,
        subject: oneLine(messageReceivedText(task.title)),
        text: `У чаті завдання «${task.title}» нове повідомлення.\n\nВідповісти можна на сторінці завдання: ${link}`,
        link,
      };
    },
    'Chat message',
  );

/** US-49. The moderator published the task, on the web or in Telegram. */
export const emailTaskPublished = (ownerId: string, task: TaskRef): Promise<void> =>
  deliver(
    ownerId,
    (to) => {
      const link = taskLink(task.id);
      return {
        to,
        subject: oneLine(taskPublishedText(task.title)),
        text: `Ваше завдання «${task.title}» опубліковано. Тепер його бачать студенти й можуть подавати відгуки.\n\nСторінка завдання: ${link}`,
        link,
      };
    },
    'Publication',
  );

/** US-49. The moderator rejected the task. `reason` is the text that was saved, word for word. */
export const emailTaskRejected = (ownerId: string, task: TaskRef, reason: string): Promise<void> =>
  deliver(
    ownerId,
    (to) => {
      const link = taskLink(task.id);
      return {
        to,
        subject: oneLine(`Ваше завдання «${task.title}» відхилено`),
        text: `${taskRejectedText(task.title, reason)}\n\nСторінка завдання: ${link}`,
        link,
      };
    },
    'Rejection',
  );
