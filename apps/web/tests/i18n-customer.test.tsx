import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestRouter, providerFuture } from '../src/app/router';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

let taskStatus: string;

beforeEach(() => {
  window.localStorage.setItem('ctoc.lang', 'en');
  taskStatus = 'published';
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === '/api/tasks/t1/applications') {
        return json({
          task: { id: 't1', title: 'Логотип для кав’ярні', status: taskStatus, priceKopecks: 50_000, deadlineAt: '2030-05-20T15:30:00.000Z', hasExecutor: taskStatus !== 'published' },
          applications:
            taskStatus === 'published'
              ? [
                  {
                    id: 'a1',
                    taskId: 't1',
                    status: 'sent',
                    note: 'Маю досвід',
                    createdAt: '2026-11-12T09:15:00.000Z',
                    student: { id: 's1', displayName: 'Олена', verified: true, skills: ['Figma'], bio: '' },
                  },
                ]
              : [],
        });
      }
      if (url === '/api/tasks/t1/result') {
        return json({
          result: {
            version: 1,
            status: 'submitted',
            revisionComment: null,
            submittedAt: '2026-11-13T10:00:00.000Z',
            files: [{ id: 'f1', name: 'logo.pdf', mime: 'application/pdf', sizeBytes: 2048, createdAt: '2026-11-12T10:00:00.000Z' }],
          },
        });
      }
      if (url === '/api/tasks/t1/messages') return json({ messages: [] });
      if (url === '/api/me/balance') return json({ balance: { availableKopecks: 150_000 } });
      return json({ status: 'ok' });
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.removeItem('ctoc.lang');
});

const openAt = (path: string) => render(<RouterProvider router={createTestRouter([path])} future={providerFuture} />);

describe('English UI on the customer pages', () => {
  it('the customer task page shows the applicants and the select confirmation in English, with the price in UAH', async () => {
    openAt('/c/tasks/t1');

    expect(await screen.findByRole('heading', { level: 2, name: 'Student applications' })).toBeInTheDocument();
    expect(screen.getByText('Fixed price: 500 UAH')).toBeInTheDocument();
    expect(screen.getByText('Verified student')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Choose as executor' }));
    const group = screen.getByRole('group', { name: 'Confirm choice: Олена' });
    expect(within(group).getByText('Choose Олена as the executor and reserve 500 UAH?')).toBeInTheDocument();
    expect(within(group).getByRole('button', { name: 'Confirm choice' })).toBeInTheDocument();
    expect(screen.queryByText('Відгуки студентів')).not.toBeInTheDocument();
    // User content stays as it was written.
    expect(screen.getByRole('heading', { level: 1, name: 'Логотип для кав’ярні' })).toBeInTheDocument();
  });

  it('a result under review has English accept and revision buttons', async () => {
    taskStatus = 'in_review';
    openAt('/c/tasks/t1');

    expect(await screen.findByRole('heading', { level: 2, name: 'Executor’s result' })).toBeInTheDocument();
    expect(await screen.findByRole('list', { name: 'Result files' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Accept the result' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send for revision' }));
    expect(screen.getByLabelText('Comment for the revision')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Прийняти результат' })).not.toBeInTheDocument();
  });

  it('the new task form is in English', async () => {
    openAt('/c/tasks/new');

    expect(await screen.findByRole('form', { name: 'New task' })).toBeInTheDocument();
    expect(screen.getByLabelText('Title')).toBeInTheDocument();
    expect(screen.getByLabelText('Price, UAH')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'In a week' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Submit for review' })).toBeInTheDocument();
    expect(screen.queryByText('Опублікувати на перевірку')).not.toBeInTheDocument();
  });

  it('the balance page is in English, with amounts in UAH', async () => {
    openAt('/c/balance');

    expect(await screen.findByText('1,500 UAH')).toBeInTheDocument();
    expect(screen.getByLabelText('Amount, UAH')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Top up (test)' })).toBeInTheDocument();
    expect(screen.getByText(/Test mode: this top-up does not charge real money/)).toBeInTheDocument();
    expect(screen.queryByText(/грн/)).not.toBeInTheDocument();
  });
});
