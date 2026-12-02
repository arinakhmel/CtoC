import { useQuery } from '@tanstack/react-query';
import { apiBlob } from '../../../lib/api';

export interface TaskPhotoInfo {
  id: string;
  mime: string;
  sizeBytes: number;
}

/** GET /api/files/:id for the photo of a task. The API serves files only to authorized users, so it is fetched with the session, not used as an `<img src>`. */
export const useTaskPhoto = (photo: TaskPhotoInfo | null | undefined) =>
  useQuery({
    queryKey: ['task-photo', photo?.id],
    enabled: !!photo,
    staleTime: Infinity,
    queryFn: () => apiBlob(`/files/${encodeURIComponent(photo!.id)}`, photo!.mime),
  });
