import { getFileStorage } from '../../platform/ports/file-storage';
import { sendTaskReview, TELEGRAM_CAPTION_MAX, TELEGRAM_TEXT_MAX, telegramConfig } from '../../platform/telegram';
import { findTaskForTelegram } from './repo';

export const TASK_POST_LABEL = 'Модерація завдання';

const uah = (kopecks: number) => `${(kopecks / 100).toFixed(2)} грн`;

/** The text of a task post, cut to `max` characters by shortening the description (a photo caption is far shorter than a message). */
export function taskPostText(
  task: { id: string; title: string; description: string; priceKopecks: number; deadlineAt: Date; customer: { id: string; displayName: string } },
  max: number,
): string {
  const head = [
    TASK_POST_LABEL,
    `«${task.title}»`,
    `Ціна: ${uah(task.priceKopecks)}`,
    `Дедлайн: ${task.deadlineAt.toISOString().slice(0, 16).replace('T', ' ')} UTC`,
    `Замовник: ${task.customer.displayName} (ID: ${task.customer.id})`,
    `Завдання: ${task.id}`,
    '',
    'Опис:',
  ].join('\n');
  const room = max - head.length - 1;
  const description = task.description.length <= room ? task.description : `${task.description.slice(0, Math.max(0, room - 1))}…`;
  return `${head}\n${description}`;
}

/**
 * api.md §4.8a. A new task in `pending_moderation` goes to the moderators' group: with the photo when one was attached, as text
 * otherwise. Runs after the commit of `createTask`. Not configured: nothing is sent. A failed send is logged and never fails the creation.
 */
export async function sendTaskToModerators(taskId: string): Promise<void> {
  const config = telegramConfig();
  if (!config) return;
  try {
    const task = await findTaskForTelegram(taskId);
    if (!task || task.status !== 'pending_moderation') return;
    let photo: { bytes: Buffer; mime: string; fileName: string } | undefined;
    if (task.photoFile) {
      try {
        photo = { bytes: await getFileStorage().get(task.photoFile.storageKey), mime: task.photoFile.mime, fileName: task.photoFile.originalName };
      } catch (error) {
        // The bytes are gone: the moderators still get the task, as text.
        console.error('Task photo could not be read for Telegram', error instanceof Error ? error.message : error);
      }
    }
    const text = taskPostText(task, photo ? TELEGRAM_CAPTION_MAX : TELEGRAM_TEXT_MAX);
    await sendTaskReview(config, { text, taskId, ...(photo ? { photo } : {}) });
  } catch (error) {
    console.error('Task was not sent to Telegram', error instanceof Error ? error.message : error);
  }
}
