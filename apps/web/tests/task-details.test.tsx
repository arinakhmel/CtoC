import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestRouter, providerFuture } from '../src/app/router';
import { expectNoBidControls } from './no-bid-controls';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const apiError = (code: string, status: number) => json({ error: { code, message: 'x' } }, status);

const task = (n: number) => ({
  id: `t${n}`,
  title: `Завдання ${n}`,
  description: `Опис завдання ${n}`,
  priceKopecks: 50_000,
  deadlineAt: '2030-05-20T15:30:00.000Z',
  publishedAt: '2026-11-10T10:00:00.000Z',
});

let respond: (url: string) => Response;

beforeEach(() => {
  respond = () => json({ tasks: [], nextCursor: null });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => (url.startsWith('/api/tasks') ? respond(url) : json({ status: 'ok' }))),
  );
});
afterEach(() => vi.unstubAllGlobals());

const flat = (text: string) => text.replace(/\s+/g, ' ');

describe('/tasks/:id page (US-13)', () => {
  it('US-13 sc.1 shows the fixed price of 500 грн and no field to offer another price', async () => {
    respond = (url) => (url === '/api/tasks/t1' ? json({ task: task(1) }) : apiError('NOT_FOUND', 404));

    render(<RouterProvider router={createTestRouter(['/tasks/t1'])} future={providerFuture} />);

    expect(await screen.findByRole('heading', { level: 2, name: 'Завдання 1' })).toBeInTheDocument();
    expect(screen.getByText('Фіксована ціна').nextElementSibling).toHaveTextContent('500 грн');
    expectNoBidControls();
  });

  it('US-13 sc.1 a task that is not available shows the not-found message', async () => {
    respond = () => apiError('NOT_FOUND', 404);

    render(<RouterProvider router={createTestRouter(['/tasks/gone'])} future={providerFuture} />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Не знайдено');
    expectNoBidControls();
  });

  it('US-13 sc.1 a failed refetch shows the error and no stale details from the cache', async () => {
    const user = userEvent.setup();
    let detailsCalls = 0;
    respond = (url) => {
      if (url === '/api/tasks/t1') {
        detailsCalls += 1;
        return detailsCalls === 1 ? json({ task: task(1) }) : apiError('NOT_FOUND', 404); // the task was taken meanwhile
      }
      return json({ tasks: [task(1)], nextCursor: null });
    };

    render(<RouterProvider router={createTestRouter(['/tasks/t1'])} future={providerFuture} />);
    expect(await screen.findByRole('heading', { level: 2, name: 'Завдання 1' })).toBeInTheDocument();

    // Leave and come back: the page mounts with the cached task and refetches it.
    await user.click(screen.getByRole('link', { name: 'До стрічки завдань' }));
    await user.click(await screen.findByRole('link', { name: 'Завдання 1' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Не знайдено');
    expect(screen.queryByRole('heading', { level: 2, name: 'Завдання 1' })).toBeNull();
    expect(flat(document.body.textContent ?? '')).not.toContain('Фіксована ціна');
    expect(detailsCalls).toBe(2);
  });
});

describe('/feed cards (US-13)', () => {
  it('US-13 sc.3 the cards show the fixed price and have no «Зробити ставку» button or price field', async () => {
    respond = () => json({ tasks: [task(1), task(2)], nextCursor: null });

    render(<RouterProvider router={createTestRouter(['/feed'])} future={providerFuture} />);

    const list = await screen.findByRole('list', { name: 'Доступні завдання' });
    const cards = within(list).getAllByRole('article');
    expect(cards).toHaveLength(2);
    for (const card of cards) expect(flat(card.textContent ?? '')).toContain('500 грн');
    expect(screen.queryByText('Зробити ставку')).toBeNull();
    expectNoBidControls();
    // each card links to the details page
    expect(within(cards[0]!).getByRole('link', { name: 'Завдання 1' })).toHaveAttribute('href', '/tasks/t1');
  });
});

describe('no auction on the feed and the task card (US-42)', () => {
  it('US-42 sc.3 the feed and its cards have no price field and no bid, haggling or auction wording', async () => {
    respond = () => json({ tasks: [task(1), task(2)], nextCursor: null });

    render(<RouterProvider router={createTestRouter(['/feed'])} future={providerFuture} />);

    const list = await screen.findByRole('list', { name: 'Доступні завдання' });
    expect(within(list).getAllByRole('article')).toHaveLength(2);
    expectNoBidControls();
  });

  it('US-42 sc.3 the task card has no price field and no bid, haggling or auction wording', async () => {
    respond = (url) => (url === '/api/tasks/t1' ? json({ task: task(1) }) : apiError('NOT_FOUND', 404));

    render(<RouterProvider router={createTestRouter(['/tasks/t1'])} future={providerFuture} />);

    expect(await screen.findByRole('heading', { level: 2, name: 'Завдання 1' })).toBeInTheDocument();
    expectNoBidControls();
  });
});

describe('/tasks/:id page: the optional photo (api.md §4.13)', () => {
  const photo = { id: 'p1', mime: 'image/png', sizeBytes: 3 };
  const fileCalls = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).startsWith('/api/files/'));

  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => 'blob:photo');
    URL.revokeObjectURL = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/files/p1') return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'Content-Type': 'application/octet-stream' } });
        return url.startsWith('/api/tasks') ? respond(url) : json({ status: 'ok' });
      }),
    );
  });

  it('a task with a photo shows it, with a text alternative, fetched with the session', async () => {
    respond = () => json({ task: { ...task(1), photo } });

    render(<RouterProvider router={createTestRouter(['/tasks/t1'])} future={providerFuture} />);

    const image = await screen.findByRole('img', { name: 'Фото до завдання «Завдання 1»' });
    expect(image).toHaveAttribute('src', 'blob:photo');
    expect(fileCalls().map(([url]) => url)).toEqual(['/api/files/p1']);
  });

  it('a task without a photo (photo: null) has no photo section at all: no image, no placeholder, no empty block, no file request', async () => {
    respond = () => json({ task: { ...task(1), photo: null } });

    const { container } = render(<RouterProvider router={createTestRouter(['/tasks/t1'])} future={providerFuture} />);

    await screen.findByRole('heading', { level: 2, name: 'Завдання 1' });
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.queryByText(/фото/i)).not.toBeInTheDocument();
    expect(container.querySelector('figure, img')).toBeNull();
    // Nothing is rendered between the description and the price block.
    const description = screen.getByText('Опис завдання 1');
    expect(description.nextElementSibling).toBe(screen.getByText('Фіксована ціна').closest('.price-block'));
    expect(fileCalls()).toHaveLength(0);
  });

  it('a task whose answer has no photo key behaves the same (the executor view)', async () => {
    respond = () => json({ task: task(1) });

    render(<RouterProvider router={createTestRouter(['/tasks/t1'])} future={providerFuture} />);

    await screen.findByRole('heading', { level: 2, name: 'Завдання 1' });
    expect(screen.queryByText(/фото/i)).not.toBeInTheDocument();
    expect(fileCalls()).toHaveLength(0);
  });

  it('a photo that cannot be loaded says so and the rest of the page still works', async () => {
    respond = () => json({ task: { ...task(1), photo } });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => (url === '/api/files/p1' ? apiError('NOT_FOUND', 404) : url.startsWith('/api/tasks') ? respond(url) : json({ status: 'ok' }))),
    );

    render(<RouterProvider router={createTestRouter(['/tasks/t1'])} future={providerFuture} />);

    expect(await screen.findByText('Фото недоступне.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Завдання 1' })).toBeInTheDocument();
  });
});
