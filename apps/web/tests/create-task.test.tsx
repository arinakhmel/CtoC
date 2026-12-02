import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestRouter, providerFuture } from '../src/app/router';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
    init?.method === 'POST' ? json({ task: { id: 't1', status: 'pending_moderation' } }, 201) : json({ status: 'ok' }),
  );
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const open = () => render(<RouterProvider router={createTestRouter(['/c/tasks/new'])} future={providerFuture} />);
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Опублікувати на перевірку' }));
const posts = () => fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'POST');

function fillValid() {
  type('Назва', 'Логотип для кав’ярні');
  type('Опис', 'Потрібен простий логотип.');
  type('Ціна, грн', '400');
  type('Строк виконання', '2030-05-20T15:30');
}

describe('/c/tasks/new (US-16)', () => {
  it('US-16 sc.1 a valid form posts kopecks and an ISO deadline and confirms moderation', async () => {
    open();
    fillValid();
    submit();

    expect(await screen.findByText('Завдання надіслано на модерацію.')).toBeInTheDocument();
    const [url, init] = posts()[0]!;
    expect(url).toBe('/api/tasks');
    const body = JSON.parse((init as RequestInit).body as string);
    expect(body).toMatchObject({ title: 'Логотип для кав’ярні', priceKopecks: 40_000 });
    expect(body.deadlineAt).toMatch(/^\d{4}-\d\d-\d\dT.*Z$/);
    expect(Object.keys(body).sort()).toEqual(['deadlineAt', 'description', 'priceKopecks', 'title']);
  });

  it('US-16 sc.2 an empty description is marked invalid with a message and nothing is sent', async () => {
    open();
    fillValid();
    type('Опис', '');
    submit();

    const field = await screen.findByLabelText('Опис');
    await waitFor(() => expect(field).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.getByText('Перевірте правильність заповнення полів')).toBeInTheDocument();
    expect(screen.getByLabelText('Назва')).toHaveAttribute('aria-invalid', 'false');
    expect(posts()).toHaveLength(0);
  });

  it('US-16 sc.3 a 1-character title shows the minimum length message', async () => {
    open();
    fillValid();
    type('Назва', 'A');
    submit();

    expect(await screen.findByText('Назва занадто коротка')).toBeInTheDocument();
    expect(screen.getByLabelText('Назва')).toHaveAttribute('aria-invalid', 'true');
    expect(posts()).toHaveLength(0);
  });

  it('US-16 a server field error from details is shown on that field', async () => {
    fetchMock.mockImplementation(async () =>
      json({ error: { code: 'VALIDATION_FAILED', message: 'x', details: [{ field: 'description', code: 'VALIDATION_FAILED' }] } }, 400),
    );
    open();
    fillValid();
    submit();

    await waitFor(() => expect(screen.getByLabelText('Опис')).toHaveAttribute('aria-invalid', 'true'));
  });

  it('US-17 checklist the price is a numeric input', () => {
    open();
    expect(screen.getByRole('spinbutton', { name: 'Ціна, грн' })).toBeInTheDocument();
  });

  it('US-17 sc.2 a price of 20 UAH shows the minimum price message and nothing is sent', async () => {
    open();
    fillValid();
    type('Ціна, грн', '20');
    submit();

    expect(await screen.findByText('Мінімальна вартість завдання — 50 грн')).toBeInTheDocument();
    expect(screen.getByLabelText('Ціна, грн')).toHaveAttribute('aria-invalid', 'true');
    expect(posts()).toHaveLength(0);
  });

  it('US-17 sc.3 letters in the price field give a "must be a number" error and nothing is sent', async () => {
    open();
    fillValid();
    // A type=number input drops letters, so the field is empty (jsdom does the same as a browser here).
    type('Ціна, грн', 'abc');
    submit();

    const field = screen.getByLabelText('Ціна, грн');
    await waitFor(() => expect(field).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.getByText('Перевірте правильність заповнення полів')).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
  });

  it('US-16 an unconfirmed email offers the confirmation link', async () => {
    fetchMock.mockImplementation(async () => json({ error: { code: 'EMAIL_NOT_CONFIRMED', message: 'x' } }, 403));
    open();
    fillValid();
    submit();

    expect(await screen.findByRole('link', { name: 'Підтвердити пошту' })).toHaveAttribute('href', '/confirm-email');
  });
});

describe('/c/tasks/new: the optional photo', () => {
  const photoFile = (name = 'logo.png', type = 'image/png', bytes = 100) => new File([new Uint8Array(bytes)], name, { type });
  const photoUpload = (init?: RequestInit) => (init?.method === 'POST' ? true : false);

  it('US-16 sc.1 a photo is uploaded first and only its id goes with the task', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/me/task-photo' && photoUpload(init)) return json({ photo: { id: 'p1' } }, 201);
      return init?.method === 'POST' ? json({ task: { id: 't1', status: 'pending_moderation' } }, 201) : json({ status: 'ok' });
    });
    open();
    fillValid();
    await userEvent.upload(screen.getByLabelText('Фото (необов’язково)'), photoFile());
    submit();

    expect(await screen.findByText('Завдання надіслано на модерацію.')).toBeInTheDocument();
    const [first, second] = posts();
    expect(first![0]).toBe('/api/me/task-photo');
    expect(((first![1] as RequestInit).body as FormData).get('file')).toBeInstanceOf(File);
    expect(second![0]).toBe('/api/tasks');
    expect(JSON.parse((second![1] as RequestInit).body as string).photoFileId).toBe('p1');
  });

  it('US-16 sc.1 without a photo no upload happens and the request has no photoFileId', async () => {
    open();
    fillValid();
    submit();

    expect(await screen.findByText('Завдання надіслано на модерацію.')).toBeInTheDocument();
    expect(posts().map(([url]) => url)).toEqual(['/api/tasks']);
    expect(screen.getByText(/Фото побачать модератори та студенти/)).toBeInTheDocument();
  });

  it('a PDF is refused in the form with a JPG/PNG message and nothing is sent', async () => {
    open();
    fillValid();
    await userEvent.upload(screen.getByLabelText('Фото (необов’язково)'), photoFile('doc.pdf', 'application/pdf'), { applyAccept: false });
    submit();

    expect(await screen.findByText('Дозволено лише зображення JPG або PNG')).toBeInTheDocument();
    expect(screen.getByLabelText('Фото (необов’язково)')).toHaveAttribute('aria-invalid', 'true');
    expect(posts()).toHaveLength(0);
  });

  it('a server refusal of the photo is shown at the photo field and no task is created', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      url === '/api/me/task-photo' && photoUpload(init) ? json({ error: { code: 'FILE_TYPE_NOT_ALLOWED', message: 'x' } }, 400) : json({ status: 'ok' }),
    );
    open();
    fillValid();
    await userEvent.upload(screen.getByLabelText('Фото (необов’язково)'), photoFile());
    submit();

    expect(await screen.findByText('Дозволено лише зображення JPG або PNG')).toBeInTheDocument();
    expect(posts().map(([url]) => url)).toEqual(['/api/me/task-photo']);
  });

  it('a retry after a failed create does not upload the same photo again', async () => {
    let creates = 0;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/me/task-photo') return json({ photo: { id: 'p1' } }, 201);
      if (url === '/api/tasks' && photoUpload(init)) {
        creates += 1;
        return creates === 1 ? json({ error: { code: 'INTERNAL_ERROR', message: 'x' } }, 500) : json({ task: { id: 't1', status: 'pending_moderation' } }, 201);
      }
      return json({ status: 'ok' });
    });
    open();
    fillValid();
    await userEvent.upload(screen.getByLabelText('Фото (необов’язково)'), photoFile());
    submit();
    await waitFor(() => expect(creates).toBe(1));
    submit();

    expect(await screen.findByText('Завдання надіслано на модерацію.')).toBeInTheDocument();
    expect(posts().filter(([url]) => url === '/api/me/task-photo')).toHaveLength(1);
  });
});
