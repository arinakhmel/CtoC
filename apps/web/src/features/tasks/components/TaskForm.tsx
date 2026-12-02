import { zodResolver } from '@hookform/resolvers/zod';
import { checkTaskPhotoUpload, createTaskSchema, type CreateTaskInput } from '@ctoc/shared';
import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { ApiClientError } from '../../../lib/api';
import { createTask, uploadTaskPhoto } from '../queries/createTask';
import { StarHint } from '../../../ui/StarHint';
import { errorText } from '../../../lib/errorText';
import { currentLang, translate, useI18n, type MessageKey } from '../../../lib/i18n';

/** The photo is not a field of the form schema: it is uploaded first and only its id goes with the task (api.md §4.4a). */
type FormValues = Omit<CreateTaskInput, 'photoFileId'>;

const FIELDS: (keyof FormValues)[] = ['title', 'description', 'priceKopecks', 'deadlineAt'];
/** The form validates the four fields; the photo has its own check and upload. */
const formSchema = createTaskSchema.omit({ photoFileId: true });

/** Message for a validation code coming from the shared schema (its zod messages are error codes). */
const messageFor = (code: string | undefined): string | undefined => (code ? errorText(code, 'VALIDATION_FAILED') : undefined);

/** The photo field has its own texts: the document ones in the dictionary say «або PDF», which is wrong here. */
const photoMessageFor = (code: string): string =>
  code === 'FILE_TYPE_NOT_ALLOWED' ? translate(currentLang(), 'taskForm.photoType') : errorText(code, 'INTERNAL_ERROR');

/** The form shows UAH; the API takes integer kopecks. Not a number gives NaN, which the schema rejects. */
const uahToKopecks = (uah: string): number => (uah.trim() === '' ? Number.NaN : Math.round(Number(uah.replace(',', '.')) * 100));
/** `datetime-local` gives local time without a zone; the API wants an ISO instant. Unparseable gives '', which the schema rejects. */
const localToIso = (local: string): string => {
  const date = new Date(local);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
};

/** `datetime-local` text for a moment `days` from now at 18:00 local time. */
const localInDays = (days: number): string => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(18, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

/** Quick deadlines under the date field. */
const DEADLINE_PRESETS: { days: number; label: MessageKey }[] = [
  { days: 3, label: 'taskForm.in3days' },
  { days: 7, label: 'taskForm.in1week' },
  { days: 14, label: 'taskForm.in2weeks' },
];

/**
 * US-16: the four required fields and nothing else. react-hook-form validates with the shared schema, so an
 * invalid field is marked at once (aria-invalid, red by CSS) and no request leaves. Server answers are mapped
 * to the same fields through `details`. The price and the deadline are converted when the value is read.
 */
export function TaskForm() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const [sent, setSent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [needsConfirm, setNeedsConfirm] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  /** A photo that is already uploaded, so a retry after a failed create does not upload it again. */
  const uploaded = useRef<{ file: File; id: string } | null>(null);
  /** Changing the key empties the file input after a successful send. */
  const [photoInputKey, setPhotoInputKey] = useState(0);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { title: '', description: '' },
  });

  const clearSent = { onChange: () => setSent(false) };
  const deadlineRef = useRef<HTMLInputElement | null>(null);
  const deadlineField = register('deadlineAt', { ...clearSent, setValueAs: localToIso });

  /** A preset fills the field: the form keeps the ISO instant, the input shows the local date and time. */
  const pickDeadline = (days: number) => {
    const local = localInDays(days);
    setValue('deadlineAt', localToIso(local), { shouldValidate: true });
    if (deadlineRef.current) deadlineRef.current.value = local;
    setSent(false);
  };

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    setNeedsConfirm(false);
    setSent(false);
    setPhotoError(null);
    try {
      let photoFileId: string | undefined;
      if (photo) {
        // The same rules as the server (shared); the server still checks the content of the file.
        const rejected = checkTaskPhotoUpload({ mime: photo.type, sizeBytes: photo.size, fileName: photo.name });
        if (rejected) {
          setPhotoError(photoMessageFor(rejected));
          return;
        }
        if (uploaded.current?.file !== photo) {
          try {
            uploaded.current = { file: photo, id: (await uploadTaskPhoto(photo)).photo.id };
          } catch (error) {
            if (error instanceof ApiClientError && error.code !== 'AUTH_REQUIRED' && error.code !== 'EMAIL_NOT_CONFIRMED') {
              setPhotoError(photoMessageFor(error.code));
              return;
            }
            throw error;
          }
        }
        photoFileId = uploaded.current.id;
      }
      await createTask(photoFileId ? { ...values, photoFileId } : values);
      reset();
      setPhoto(null);
      uploaded.current = null;
      setPhotoInputKey((key) => key + 1);
      setSent(true);
    } catch (error) {
      if (error instanceof ApiClientError && error.code === 'AUTH_REQUIRED') {
        navigate('/login', { replace: true });
        return;
      }
      if (!(error instanceof ApiClientError)) {
        setFormError(errorText('INTERNAL_ERROR'));
        return;
      }
      let mapped = 0;
      for (const detail of error.details) {
        const field = FIELDS.find((name) => name === detail.field);
        if (field) {
          setError(field, { type: 'server', message: messageFor(detail.code) });
          mapped += 1;
        }
      }
      if (mapped === 0) {
        setFormError(errorText(error.code));
      }
      setNeedsConfirm(error.code === 'EMAIL_NOT_CONFIRMED');
    }
  });

  const fieldMessage = (name: keyof FormValues) => {
    const error = errors[name];
    return error?.type === 'server' ? error.message : messageFor(error?.message);
  };

  return (
    <form onSubmit={onSubmit} noValidate aria-label={t('taskForm.form')}>
      <p>
        <label htmlFor="title">{t('taskForm.title')}</label>
        <input id="title" type="text" aria-invalid={!!errors.title} aria-describedby="title-error" {...register('title', clearSent)} />
        <span id="title-error" role="alert">
          {fieldMessage('title')}
        </span>
      </p>
      <StarHint label={t('taskForm.titleExample')}>
        <p>{t('taskForm.titleSample')}</p>
        <p>{t('taskForm.titleTip')}</p>
      </StarHint>
      <p>
        <label htmlFor="description">{t('taskForm.description')}</label>
        <textarea id="description" rows={6} aria-invalid={!!errors.description} aria-describedby="description-error" {...register('description', clearSent)} />
        <span id="description-error" role="alert">
          {fieldMessage('description')}
        </span>
      </p>
      <StarHint label={t('taskForm.descriptionExample')}>
        <p>{t('taskForm.descriptionSample1')}</p>
        <p>{t('taskForm.descriptionSample2')}</p>
        <p>{t('taskForm.descriptionSample3')}</p>
      </StarHint>
      <p>
        <label htmlFor="price">{t('taskForm.price')}</label>
        <span className="input-suffix" data-suffix={t('taskForm.currency')}>
          <input
            id="price"
            type="number"
            min={0}
            step="0.01"
            inputMode="decimal"
            aria-invalid={!!errors.priceKopecks}
            aria-describedby="price-error"
            {...register('priceKopecks', { ...clearSent, setValueAs: uahToKopecks })}
          />
        </span>
        <span id="price-error" role="alert">
          {fieldMessage('priceKopecks')}
        </span>
      </p>
      <p>
        <label htmlFor="photo">{t('taskForm.photo')}</label>
        <input
          key={photoInputKey}
          id="photo"
          type="file"
          accept="image/jpeg,image/png"
          aria-invalid={photoError ? true : undefined}
          aria-describedby="photo-hint photo-error"
          onChange={(event) => {
            setPhoto(event.target.files?.[0] ?? null);
            setPhotoError(null);
            setSent(false);
          }}
        />
        <span id="photo-hint">{t('taskForm.photoHint')}</span>
        <span id="photo-error" role="alert">
          {photoError}
        </span>
      </p>
      <p>
        <label htmlFor="deadline">{t('taskForm.deadline')}</label>
        <input
          id="deadline"
          type="datetime-local"
          aria-invalid={!!errors.deadlineAt}
          aria-describedby="deadline-error"
          {...deadlineField}
          ref={(element) => {
            deadlineField.ref(element);
            deadlineRef.current = element;
          }}
        />
        <span className="date-presets" role="group" aria-label={t('taskForm.presets')}>
          {DEADLINE_PRESETS.map((preset) => (
            <button key={preset.days} type="button" className="button-quiet" onClick={() => pickDeadline(preset.days)}>
              {t(preset.label)}
            </button>
          ))}
        </span>
        <span id="deadline-error" role="alert">
          {fieldMessage('deadlineAt')}
        </span>
      </p>

      {formError && (
        <p role="alert">
          {formError} {needsConfirm && <Link to="/confirm-email">{t('common.confirmEmail')}</Link>}
        </p>
      )}
      <button type="submit" disabled={isSubmitting}>
        {t('taskForm.submit')}
      </button>
      {sent && <p role="status">{t('taskForm.sent')}</p>}
    </form>
  );
}
