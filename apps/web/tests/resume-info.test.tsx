import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EXPERIENCE_CONFIRMED_LABEL_UK } from '@ctoc/shared';
import { createTestRouter, providerFuture } from '../src/app/router';

/**
 * US-05: the public page /resume-info. A visitor has no session: `/api/me` answers 401, and the page must still open. The page is
 * static (no API). sc.2 is a content check (W-17, decided): the text has no claim that a user adds projects themselves.
 */

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => (url === '/api/me' ? json({ error: { code: 'AUTH_REQUIRED', message: 'x' } }, 401) : json({ status: 'ok' }))),
  );
});

const open = async () => {
  render(<RouterProvider router={createTestRouter(['/resume-info'])} future={providerFuture} />);
  return within(await screen.findByRole('main'));
};
const pageText = async () => (await open()).getByRole('article', { name: 'Як підтверджуємо досвід' }).textContent ?? '';

describe('/resume-info the public page (US-05 sc.1)', () => {
  it('US-05 sc.1 a visitor reaches the page from the landing page and sees the explanation', async () => {
    render(<RouterProvider router={createTestRouter(['/'])} future={providerFuture} />);
    const link = within(await screen.findByRole('main')).getByRole('link', { name: 'Як підтверджується досвід у резюме' });
    expect(link).toHaveAttribute('href', '/resume-info');

    await userEvent.click(link);

    expect(await screen.findByRole('heading', { level: 1, name: 'Як підтверджуємо досвід' })).toBeInTheDocument();
  });

  it('US-05 sc.1 a visitor without a session sees the page, not the login form', async () => {
    const main = await open();

    expect(await main.findByRole('heading', { level: 1, name: 'Як підтверджуємо досвід' })).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Вхід' })).toBeNull();
    expect(screen.queryByText('Увійдіть, щоб продовжити')).toBeNull();
  });

  it('US-05 sc.1 the page explains that the platform creates the verified record by itself after the customer accepts the result', async () => {
    const text = await pageText();

    expect(text).toMatch(/автоматично створює платформа/);
    expect(text).toMatch(/замовник\s+прийняв/);
    expect(text).toContain(`«${EXPERIENCE_CONFIRMED_LABEL_UK}»`);
  });

  it('US-05 sc.1 the page says the record cannot be added or edited by hand, even by the student', async () => {
    const text = await pageText();

    expect(text).toMatch(/не можна додати чи змінити вручну/);
    expect(text).toMatch(/самому студентові/);
  });

  it('US-05 sc.1 the page links to the sign-up', async () => {
    const main = await open();

    expect(main.getByRole('link', { name: 'Зареєструватися' })).toHaveAttribute('href', '/register');
  });
});

describe('/resume-info no manual-adding claim (US-05 sc.2)', () => {
  it('US-05 sc.2 // W-17, decided: the text does not say that a user adds projects or records themselves', async () => {
    const text = (await pageText()).toLowerCase();
    // «не можна додати вручну» is the wanted wording, so it is removed before the check.
    const claims = text.replace(/не можна додати чи змінити вручну/g, '');

    expect(claims).not.toMatch(/(ви|студент|користувач)\S*\s+(сам\S*\s+)?(додає|додаєте|додайте)\s+(свої\s+)?(проєкт|проект|запис)/);
    expect(claims).not.toMatch(/додайте\s+(свої\s+)?(проєкт|проект|запис)/);
    expect(claims).not.toMatch(/самостійно\s+(додає|додайте|додаєте|створює)/);
    expect(claims).not.toMatch(/вручну\s+додає/);
  });

  it('US-05 sc.2 the only author of the record named on the page is the platform', async () => {
    const text = await pageText();

    expect(text).toMatch(/не пишете ви і не пише замовник/);
    expect(text).toMatch(/автоматично/);
  });
});

describe('/resume-info the visual example (US-05 sc.3)', () => {
  it('US-05 sc.3 the page has an example record with a task title, a description, a date and the confirmed mark', async () => {
    const main = await open();

    const example = within(main.getByRole('list', { name: 'Приклад запису про досвід' }));
    expect(example.getByRole('heading', { level: 3, name: /Telegram-бот/ })).toBeInTheDocument();
    expect(example.getByText(EXPERIENCE_CONFIRMED_LABEL_UK)).toBeInTheDocument();
    expect(example.getByText('14.03.2026').tagName).toBe('TIME');
    expect(example.getByText(/Node\.js/)).toBeInTheDocument();
  });

  it('US-05 sc.3 the example is named as an illustration, not as a real record', async () => {
    const main = await open();

    expect(main.getByRole('heading', { level: 2, name: 'Приклад запису' })).toBeInTheDocument();
    expect(main.getByText(/Це ілюстрація/)).toBeInTheDocument();
  });
});
