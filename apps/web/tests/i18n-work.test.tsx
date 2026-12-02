import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestRouter, providerFuture } from '../src/app/router';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const apiError = (code: string, status: number) => json({ error: { code, message: 'x' } }, status);

const DEADLINE = '2030-05-20T15:30:00.000Z';
const openTask = {
  id: 't1',
  title: 'Логотип для кав’ярні',
  description: 'Потрібен логотип у двох кольорах.',
  priceKopecks: 50_000,
  netKopecks: 45_000,
  deadlineAt: DEADLINE,
  publishedAt: '2026-11-10T10:00:00.000Z',
};
const work = { ...openTask, commissionKopecks: 5_000, status: 'in_progress', assignedAt: '2026-11-11T10:00:00.000Z' };

let respond: (url: string, init?: RequestInit) => Response;

beforeEach(() => {
  window.localStorage.setItem('ctoc.lang', 'en');
  respond = () => json({ status: 'ok' });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => respond(url, init)));
});
afterEach(() => {
  window.localStorage.removeItem('ctoc.lang');
  vi.unstubAllGlobals();
});

const openAt = (path: string) => render(<RouterProvider router={createTestRouter([path])} future={providerFuture} />);

describe('English UI on the student work pages', () => {
  it('task details: the price block, the deadline and the apply buttons are in English, the price in UAH', async () => {
    respond = (url, init) => {
      if (url === '/api/tasks/t1') return json({ task: openTask });
      if (url === '/api/tasks/t1/applications' && init?.method === 'POST') return apiError('STUDENT_NOT_VERIFIED', 403);
      return json({ status: 'ok' });
    };
    openAt('/tasks/t1');

    expect(await screen.findByRole('heading', { level: 2, name: 'Логотип для кав’ярні' })).toBeInTheDocument();
    expect(screen.getByText('Fixed price').nextElementSibling).toHaveTextContent('500 UAH');
    expect(screen.getByText('You will receive (after commission)')).toBeInTheDocument();
    expect(screen.getByText(/Due by:/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Apply for the task' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to the task feed' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Відгукнутися' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(await screen.findByText(/Complete your student verification/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Get verified' })).toHaveAttribute('href', '/me/verification');
  });

  it('my applications: status, price and empty-tab texts are in English', async () => {
    respond = (url) =>
      url === '/api/me/applications'
        ? json({ applications: [{ id: 'a1', taskId: 't1', status: 'sent', note: 'Привіт', createdAt: '2026-11-12T09:15:00.000Z', task: { id: 't1', title: 'Логотип для кав’ярні', priceKopecks: 50_000 } }] })
        : json({ status: 'ok' });
    openAt('/me/applications');

    const item = await screen.findByRole('article', { name: 'Логотип для кав’ярні' });
    expect(within(item).getByText('Sent')).toBeInTheDocument();
    expect(within(item).getByText('Customer’s price: 500 UAH')).toBeInTheDocument();
    expect(within(item).getByText('Note: Привіт')).toBeInTheDocument();
    expect(within(item).queryByText('Надіслано')).not.toBeInTheDocument();
  });

  it('my work: the empty list reads in English', async () => {
    respond = (url) => (url === '/api/me/work' ? json({ tasks: [] }) : json({ status: 'ok' }));
    openAt('/me/work');

    expect(await screen.findByText(/No active tasks yet\./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Find a task' })).toHaveAttribute('href', '/feed');
  });

  it('my work: an item shows the status and the agreed price in English', async () => {
    respond = (url) => (url === '/api/me/work' ? json({ tasks: [work] }) : json({ status: 'ok' }));
    openAt('/me/work');

    const item = await screen.findByRole('article', { name: 'Логотип для кав’ярні' });
    expect(within(item).getByText('Agreed price: 500 UAH')).toBeInTheDocument();
    expect(within(item).queryByText(/Узгоджена ціна/)).not.toBeInTheDocument();
  });

  it('workspace: terms, result upload and chat are in English', async () => {
    respond = (url) => {
      if (url === '/api/tasks/t1') return json({ task: work });
      if (url === '/api/tasks/t1/messages')
        return json({ messages: [{ id: 'm1', from: 'customer', mine: false, body: 'Добрий день', createdAt: '2026-11-12T09:15:00.000Z' }] });
      if (url === '/api/tasks/t1/result') return json({ result: null });
      return json({ status: 'ok' });
    };
    openAt('/work/t1');

    expect(await screen.findByRole('heading', { level: 1, name: 'Логотип для кав’ярні' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Task terms' })).toBeInTheDocument();
    expect(screen.getByText('Agreed price')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Result' })).toBeInTheDocument();
    expect(screen.getByRole('form', { name: 'Result upload' })).toBeInTheDocument();
    expect(screen.getByLabelText('Result file (up to 50 MB)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save result' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send for review' })).toBeDisabled();
    expect(screen.getByRole('heading', { level: 2, name: 'Chat with the customer' })).toBeInTheDocument();
    expect(await screen.findByText('Customer:')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Back to my active tasks' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Надіслати на перевірку' })).not.toBeInTheDocument();
  });
});
