import type { Page } from '@playwright/test';

import { expect, expectAccessible, seen, signIn, test } from '../fixtures';
import { type Account, guest, host } from '../sample';

// Where to go, as whom, and what shows that the figures have arrived.
const screens: { path: string; as?: Account; ready: (page: Page) => ReturnType<Page['locator']> }[] = [
  { path: '/', ready: (p) => p.getByRole('link', { name: /^Lantern studio/ }) },
  { path: '/market', ready: (p) => seen(p, '₱35,000/mo') },
  { path: '/market/check', ready: (p) => p.getByRole('button', { name: 'Cebu City' }) },
  { path: '/stays', ready: (p) => p.getByRole('link', { name: /^Lantern studio/ }) },
  { path: '/stays/1?in=2026-12-30&out=2027-01-02', ready: (p) => seen(p, '₱7,850') },
  { path: '/sign-in', ready: (p) => p.getByLabel('Password', { exact: true }) },
  { path: '/under-the-hood', ready: (p) => p.getByRole('heading', { name: 'Under the hood', level: 1 }) },
  { path: '/about', ready: (p) => p.getByRole('heading', { name: 'About the data', level: 1 }) },
  { path: '/trips', as: guest, ready: (p) => seen(p, 'Waiting for host') },
  { path: '/account', as: guest, ready: (p) => p.getByLabel('Display name') },
  { path: '/host', as: host, ready: (p) => p.getByRole('button', { name: 'Decline' }) },
  { path: '/host/stays/1', as: host, ready: (p) => seen(p, 'Nothing blocked.') },
];

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(colorScheme, () => {
    test.use({ colorScheme });

    for (const { path, as, ready } of screens) {
      test(`${path} has no problem axe can find`, async ({ page, backend }) => {
        backend.addBooking({ stay: 2, from: '2027-01-08', to: '2027-01-11', status: 'pending' });
        if (as) await signIn(page, as, path);
        else await page.goto(path);
        await expect(ready(page)).toBeVisible();
        await expect(page.getByRole('status', { name: 'Loading' })).toHaveCount(0);
        await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
        await expectAccessible(page);
      });
    }

    test('dialogs and messages too', async ({ page }) => {
      await page.goto('/stays?q=nowhere');
      await expect(seen(page, /^No stays match/)).toBeVisible();
      await expectAccessible(page);
      for (const [button, dialog] of [['Any dates', 'When and who'], ['Filters', 'Filters']]) {
        await page.getByRole('button', { name: button, exact: true }).click();
        await expect(page.getByRole('dialog', { name: dialog })).toBeVisible();
        await expectAccessible(page);
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toHaveCount(0);
      }
    });
  });
}
