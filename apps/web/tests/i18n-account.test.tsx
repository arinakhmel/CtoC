import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestRouter, providerFuture } from '../src/app/router';

/**
 * The English UI (header switch → localStorage `ctoc.lang` = `en`) on the account and public pages: login, sign-up, verification,
 * payment safety, terms, notifications. The Ukrainian texts of these pages are covered by their own tests.
 */

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const apiError = (code: string, status: number) => json({ error: { code, message: 'x' } }, status);

beforeEach(() => {
  window.localStorage.setItem('ctoc.lang', 'en');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === '/api/auth/login') return apiError('INVALID_CREDENTIALS', 401);
      if (url === '/api/me/verification') {
        return json({ verification: { id: 'v1', status: 'rejected', label: 'Відхилено', reason: 'Blurry photo', createdAt: '2026-11-10T10:00:00.000Z', decidedAt: null } });
      }
      if (url === '/api/public/settings') return json({ commissionBp: 1000 });
      if (url === '/api/me/notifications') {
        return json({
          notifications: [
            { id: 'n1', type: 'executor_selected', text: 'Вас обрано виконавцем', payload: { taskId: 't1', taskTitle: 'Парсер' }, read: false, createdAt: '2026-11-12T09:15:00.000Z' },
          ],
        });
      }
      return json({ status: 'ok' });
    }),
  );
});
afterEach(() => {
  window.localStorage.removeItem('ctoc.lang');
  vi.unstubAllGlobals();
});

const openAt = (path: string) => render(<RouterProvider router={createTestRouter([path])} future={providerFuture} />);

describe('English UI on the account and public pages', () => {
  it('/login: the form, its links and an API error are in English', async () => {
    const user = userEvent.setup();
    openAt('/login');

    await user.type(await screen.findByLabelText('Email'), 'user@university.edu.ua');
    await user.type(screen.getByLabelText('Password'), 'secret-pass');
    await user.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByText('Wrong email or password')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Forgot your password?' })).toHaveAttribute('href', '/forgot-password');
    expect(screen.getByRole('link', { name: 'Create an account' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Увійти' })).toBeNull();
  });

  it('/register: the role choice and the fields are in English', async () => {
    openAt('/register');

    const form = await screen.findByRole('form', { name: 'Sign up' });
    expect(within(form).getByRole('group', { name: 'I am signing up as' })).toBeInTheDocument();
    expect(within(form).getByLabelText('Student')).toBeInTheDocument();
    expect(within(form).getByLabelText('Display name')).toBeInTheDocument();
    expect(within(form).getByRole('button', { name: 'Sign up' })).toBeInTheDocument();
    expect(screen.queryByText('Зареєструватися')).toBeNull();
  });

  it('/me/verification: the status, the reason and the upload form are in English', async () => {
    openAt('/me/verification');

    expect(await screen.findByRole('heading', { level: 2, name: 'Request status' })).toBeInTheDocument();
    expect(screen.getByText('Reason: Blurry photo')).toBeInTheDocument();
    expect(screen.queryByText('Відхилено')).toBeNull();
    expect(screen.getByRole('button', { name: 'Send for review' })).toBeInTheDocument();
  });

  it('/payment-safety: the stages of the deal are in English', async () => {
    openAt('/payment-safety');

    const main = within(await screen.findByRole('main'));
    expect(await main.findByRole('heading', { level: 2, name: 'How a deal goes' })).toBeInTheDocument();
    expect(main.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'The customer reserves the money',
      'Doing the task',
      'Checking the result',
      'Payout to a card',
    ]);
    expect(main.queryByText('Як проходить угода')).toBeNull();
  });

  it('/terms: the commission sentence is in English', async () => {
    openAt('/terms');

    expect(await screen.findByText(/CtoC commission:/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Platform commission' })).toBeInTheDocument();
  });

  it('/notifications: the marks and actions are in English; the text from the server stays as it is', async () => {
    openAt('/notifications');

    const article = await screen.findByRole('article', { name: 'Вас обрано виконавцем' });
    expect(within(article).getByText('New:')).toBeInTheDocument();
    expect(within(article).getByRole('link', { name: 'Open the task' })).toHaveAttribute('href', '/work/t1');
    expect(within(article).getByRole('button', { name: 'Mark as read' })).toBeInTheDocument();
    expect(screen.queryByText('Позначити прочитаним')).toBeNull();
  });
});
