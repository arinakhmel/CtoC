import { useEffect, useState } from 'react';
import { useI18n } from '../../../lib/i18n';
import { useTaskPhoto, type TaskPhotoInfo } from '../queries/photo';

/**
 * The photo of a task, loaded with the session. It renders only what it has to say: a loading note, an error, or the image.
 * The caller decides whether there is a photo at all: with none, nothing is rendered by the caller (no placeholder, no empty block).
 */
export function TaskPhoto({ photo, title }: { photo: TaskPhotoInfo; title: string }) {
  const query = useTaskPhoto(photo);
  const { t } = useI18n();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!query.data) return;
    const objectUrl = URL.createObjectURL(query.data);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [query.data]);

  if (query.isError) return <p role="alert">{t('photo.error')}</p>;
  if (!url) return <p role="status">{t('photo.loading')}</p>;
  return <img src={url} alt={t('photo.alt', { title })} style={{ maxWidth: '100%', maxHeight: '24rem' }} />;
}
