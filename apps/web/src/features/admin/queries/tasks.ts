import type { ModTaskStatus } from '@ctoc/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiBlob, apiFetch, apiPost } from '../../../lib/api';

export interface ModTask {
  id: string;
  title: string;
  description: string;
  priceKopecks: number;
  deadlineAt: string;
  customer: { id: string; displayName: string };
  status: ModTaskStatus;
  moderationReason: string | null;
  /** The optional photo of the customer; only moderators can download it (api.md §4.4a). */
  photo: { id: string; mime: string; sizeBytes: number } | null;
  createdAt: string;
}

/** GET /api/files/:id for the photo of a task. The API serves files only to authorized users, so it is fetched with the session, not used as an `<img src>`. */
export const useTaskPhoto = (photo: ModTask['photo']) =>
  useQuery({
    queryKey: ['mod', 'task-photo', photo?.id],
    enabled: !!photo,
    staleTime: Infinity,
    queryFn: () => apiBlob(`/files/${encodeURIComponent(photo!.id)}`, photo!.mime),
  });

const queueKey = ['mod', 'tasks'] as const;

/** GET /api/mod/tasks (api.md §4.14a). US-40. Waiting tasks, oldest first. */
export const useTaskQueue = () =>
  useQuery({
    queryKey: queueKey,
    queryFn: () => apiFetch<{ items: ModTask[] }>('/mod/tasks?status=pending_moderation').then((body) => body.items),
  });

/** POST /api/mod/tasks/:id/publish and /reject (api.md §4.14a). The queue is fetched again afterwards: the row leaves it. */
export const useDecideTask = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (decision: { id: string; action: 'publish' } | { id: string; action: 'reject'; reason: string }) =>
      apiPost<{ task: ModTask }>(`/mod/tasks/${encodeURIComponent(decision.id)}/${decision.action}`, decision.action === 'reject' ? { reason: decision.reason } : {}),
    onSettled: () => client.invalidateQueries({ queryKey: queueKey }),
  });
};
