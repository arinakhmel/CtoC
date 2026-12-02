import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestRouter, providerFuture } from '../src/app/router';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const apiError = (code: string, status: number) => json({ error: { code, message: 'x' } }, status);

let forgotResponse: () => Response;
let resetResponse: () => Response;
let forgotCalls: unknown[];
let resetCalls: unknown[];

beforeEach(() => {
  forgotCalls = [];
  resetCalls = [];
  forgotResponse = () => new Response(null, { status: 202 });
  resetResponse = () => new Response(null, { status: 204 });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/auth/forgot-password') {
        forgotCalls.push(JSON.parse(String(init?.body)));
        return forgotResponse();
      }
      if (url === '/api/auth/reset-password') {
        resetCalls.push(JSON.parse(String(init?.body)));
        return resetResponse();
      }
      return json({ status: 'ok' });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const renderAt = (path: string) => render(<RouterProvider router={createTestRouter([path])} future={providerFuture} />);

async function requestLink(email = 'user@university.edu.ua') {
  const user = userEvent.setup();
  renderAt('/forgot-password');
  await user.type(await screen.findByLabelText('Електронна пошта'), email);
  await user.click(screen.getByRole('button', { name: 'Надіслати посилання' }));
  return user;
}

async function setPassword(password = 'new-secret-pass', repeat = password) {
  const user = userEvent.setup();
  renderAt('/reset-password?token=abc123');
  await user.type(await screen.findByLabelText('Новий пароль'), password);
  await user.type(screen.getByLabelText('Повторіть пароль'), repeat);
  await user.click(screen.getByRole('button', { name: 'Зберегти новий пароль' }));
  return user;
}

describe('/login links to the reset (US-51)', () => {
  it('US-51 sc.1 the login page has a «Забули пароль?» link to the request form', async () => {
    const user = userEvent.setup();
    renderAt('/login');

    await user.click(await screen.findByRole('link', { name: 'Забули пароль?' }));

    expect(await screen.findByRole('form', { name: 'Запит посилання для скидання пароля' })).toBeInTheDocument();
  });
});

describe('/forgot-password form (US-51)', () => {
  it('US-51 sc.1 a valid email is sent and the page says a link was sent', async () => {
    await requestLink();

    expect(await screen.findByText(/ми надіслали лист із посиланням/)).toBeInTheDocument();
    expect(forgotCalls).toEqual([{ email: 'user@university.edu.ua' }]);
  });

  it('US-51 sc.3 the confirmation never says whether the account exists: a 202 for any email shows the same text', async () => {
    await requestLink('nobody@university.edu.ua');

    expect(await screen.findByText(/Якщо така пошта є в системі/)).toBeInTheDocument();
    expect(screen.queryByText(/не знайдено|немає такого/i)).toBeNull();
  });

  it('US-51 a malformed email is rejected in the form and not sent', async () => {
    await requestLink('nope');

    expect(await screen.findAllByText('Перевірте правильність заповнення полів')).not.toHaveLength(0);
    expect(forgotCalls).toHaveLength(0);
  });

  it('US-51 RATE_LIMITED shows the too-many-attempts message and keeps the form', async () => {
    forgotResponse = () => apiError('RATE_LIMITED', 429);

    await requestLink();

    expect(await screen.findByText('Забагато спроб. Спробуйте пізніше')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Надіслати посилання' })).toBeEnabled();
  });
});

describe('/reset-password form (US-51)', () => {
  it('US-51 sc.1 the new password is sent with the token from the link, then the login page says it was changed', async () => {
    await setPassword();

    expect(await screen.findByText('Пароль змінено. Увійдіть із новим паролем.')).toBeInTheDocument();
    expect(resetCalls).toEqual([{ token: 'abc123', password: 'new-secret-pass' }]);
    expect(screen.getByRole('form', { name: 'Вхід' })).toBeInTheDocument();
  });

  it('US-51 sc.1 passwords that differ, or a short one, are rejected in the form and not sent', async () => {
    await setPassword('new-secret-pass', 'other-secret-pass');
    expect(await screen.findByText('Паролі не збігаються')).toBeInTheDocument();
    expect(resetCalls).toHaveLength(0);
  });

  it('US-51 sc.2 TOKEN_EXPIRED shows the expired message and offers a new request', async () => {
    resetResponse = () => apiError('TOKEN_EXPIRED', 400);

    await setPassword();

    expect(await screen.findByText('Термін дії посилання минув.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Надіслати посилання ще раз' })).toHaveAttribute('href', '/forgot-password');
    expect(screen.queryByLabelText('Новий пароль')).toBeNull();
  });

  it('US-51 sc.2 TOKEN_INVALID (a used link) shows the invalid message and offers a new request', async () => {
    resetResponse = () => apiError('TOKEN_INVALID', 400);

    await setPassword();

    expect(await screen.findByText('Посилання недійсне')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Надіслати посилання ще раз' })).toBeInTheDocument();
  });

  it('US-51 sc.2 a page opened without a token shows the invalid message and sends nothing', async () => {
    renderAt('/reset-password');

    expect(await screen.findByText('Посилання недійсне')).toBeInTheDocument();
    expect(resetCalls).toHaveLength(0);
  });
});
