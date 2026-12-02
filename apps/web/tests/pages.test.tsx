import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hrefFor } from '../src/app/Layout';
import { PAGE_NAMES } from '../src/app/navigation';
import { createTestRouter, providerFuture } from '../src/app/router';
import { PAGES } from '../src/routes.config';

beforeEach(() => {
  // The layout calls GET /api/health; these tests are about the pages, so the API is "up".
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ status: 'ok' }), { status: 200 })));
});

const renderAt = (path: string) => render(<RouterProvider router={createTestRouter([path])} future={providerFuture} />);

/** Pages with a real implementation have their own tests (for example tests/register.test.tsx). */
const IMPLEMENTED_PAGES = ['/register', '/confirm-email', '/forgot-password', '/reset-password', '/login', '/me/verification', '/u/:userId', '/me/profile', '/feed', '/tasks/:id', '/c/tasks/new', '/c/tasks', '/me/applications', '/notifications', '/me/work', '/work/:taskId', '/c/tasks/:id', '/c/balance', '/me/finance', '/mod/withdrawals', '/mod/verifications', '/mod/tasks', '/terms', '/mod/settings', '/', '/payment-safety', '/resume-info', '/legal/terms', '/legal/privacy', '/legal/safe-deal'];

describe('overview.md §4: every page stub renders what the router promises', () => {
  it.each(PAGES.filter((page) => !IMPLEMENTED_PAGES.includes(page.path)).map((page) => [page.path, page] as const))('%s shows its title, its stories and the way home', async (_path, page) => {
    renderAt(hrefFor(page.path));

    const main = within(screen.getByRole('main'));
    // English team titles are shown as the short Ukrainian name (PageTitle).
    const shown = /[а-яіїєґ]/i.test(page.title) ? page.title : PAGE_NAMES[page.path]!.uk;
    expect(await main.findByRole('heading', { level: 1, name: shown })).toBeInTheDocument();

    for (const story of page.stories) {
      expect(main.getByRole('link', { name: story })).toHaveAttribute('href', expect.stringContaining('requirements.md'));
    }
    if (page.stories.length === 0) expect(main.getByText(/ще немає історії/)).toBeInTheDocument();

    expect(main.getByRole('link', { name: '← На головну' })).toHaveAttribute('href', '/');
  });

  it('overview.md §4: the landing page is served at /', async () => {
    renderAt('/');
    const landing = PAGES.find((page) => page.path === '/')!;
    expect(await screen.findByRole('heading', { level: 1, name: landing.title })).toBeInTheDocument();
  });
});

describe('overview.md §4: unknown addresses', () => {
  it('show the not-found page with a link to the landing page', async () => {
    renderAt('/no/such/page');
    const main = within(screen.getByRole('main'));
    expect(await main.findByRole('heading', { level: 1, name: 'Сторінку не знайдено' })).toBeInTheDocument();
    expect(main.getByRole('link', { name: 'На головну' })).toHaveAttribute('href', '/');
  });

  it('keep the layout: the «Усі сторінки» menu lists every page', async () => {
    renderAt('/no/such/page');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Усі сторінки' }));
    const nav = within(await screen.findByRole('navigation', { name: 'Pages' }));
    expect(nav.getAllByRole('link')).toHaveLength(PAGES.length);
  });
});
