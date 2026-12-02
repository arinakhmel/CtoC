import { apiFetch } from '../../../lib/api';

export interface CreateTaskPayload {
  title: string;
  description: string;
  priceKopecks: number;
  deadlineAt: string;
  /** Optional: the id from `uploadTaskPhoto`. Left out when there is no photo. */
  photoFileId?: string;
}

/** POST /api/tasks (api.md §4.4). The server sets the status; the task goes to moderation. */
export const createTask = (payload: CreateTaskPayload) =>
  apiFetch<{ task: { id: string; status: string } }>('/tasks', { method: 'POST', body: JSON.stringify(payload) });

/** POST /api/me/task-photo, multipart field `file` (api.md §4.4a). Step one of an optional photo. */
export const uploadTaskPhoto = (file: File) => {
  const body = new FormData();
  body.append('file', file);
  return apiFetch<{ photo: { id: string } }>('/me/task-photo', { method: 'POST', body });
};
