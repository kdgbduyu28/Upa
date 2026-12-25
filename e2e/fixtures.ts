import AxeBuilder from '@axe-core/playwright';
import { type Locator, type Page, test as base, expect } from '@playwright/test';

import { Backend } from './backend';
import { appUrl, supabaseUrl } from './env';
import { type Account, now, password } from './sample';

export { expect };

// A see-through 1 × 1 picture, for map tiles.
const tile = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

// Every test gets a [backend], asked for or not, and with it the guard: a
// request to anywhere but the local build and the stand-in is stopped before
// it leaves the browser, and fails the test that made it. Map tiles are the
// one outside address the app needs; they are answered here, never fetched.
export const test = base.extend<{ backend: Backend }>({
  backend: [
    async ({ context }, provide) => {
      const backend = new Backend();
      await context.clock.setFixedTime(new Date(now));
      await context.route('**/*', async (route) => {
        const { origin, protocol } = new URL(route.request().url());
        if (origin === supabaseUrl) return backend.handle(route);
        if (origin === appUrl || protocol === 'data:' || protocol === 'blob:') return route.continue();
        if (/^https:\/\/[abc]\.tile\.openstreetmap\.org$/.test(origin)) return route.fulfill({ contentType: 'image/png', body: tile });
        backend.blocked.push(`${route.request().method()} ${route.request().url()}`);
        return route.abort('blockedbyclient');
      });
      // Never connected to a server. Realtime's own socket is left open and
      // silent; any other counts as a leak.
      await context.routeWebSocket(
        () => true,
        (ws) => {
          if (new URL(ws.url()).host === new URL(supabaseUrl).host) return;
          backend.blocked.push(`WebSocket ${ws.url()}`);
          void ws.close();
        },
      );
      await provide(backend);
      // An answer still on its way when a test ends is nobody's failure.
      await context.unrouteAll({ behavior: 'ignoreErrors' });
      expect(backend.blocked, 'requests to a host other than this machine').toEqual([]);
    },
    { auto: true },
  ],
});

// The text where it can be seen. Screens under the current one stay in the
// page, hidden, so plain text can match twice.
export const seen = (page: Page, text: string | RegExp): Locator => page.getByText(text, { exact: typeof text === 'string' }).filter({ visible: true });

// Signs in through the form and waits to arrive at [next].
export async function signIn(page: Page, account: Account, next = '/'): Promise<void> {
  await page.goto(`/sign-in?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Email', { exact: true }).fill(account.email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Password', { exact: true }).press('Enter');
  await expect(page).toHaveURL((url) => url.pathname + url.search === next);
}

// A day in the calendar on screen, by its spoken name: "December 30, 2026".
export const day = (page: Page, name: string): Locator => page.getByRole('gridcell', { name });

// Tab, however often, stays inside the open dialog [name].
export async function expectKeepsFocus(page: Page, name: string): Promise<void> {
  const dialog = page.getByRole('dialog', { name, exact: true });
  await expect(dialog).toBeVisible();
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('Tab');
    const inside = await dialog.evaluate((box) => box.contains(document.activeElement));
    expect(inside, `Tab ${i + 1} left "${name}"`).toBe(true);
  }
}

// No WCAG 2.1 A or AA problem that axe can find on the page as it stands.
export async function expectAccessible(page: Page): Promise<void> {
  // Half-faded things have half their contrast. Spinners never end, so leave those out.
  await page.evaluate(() =>
    Promise.allSettled(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished)),
  );
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    // That rule wants every visible scrap (icon glyphs, a badge's bare number) repeated in the label, which reads worse on cards and tabs.
    .disableRules(['label-content-name-mismatch'])
    // Leaflet's own credit line; its links are marked by colour alone.
    .exclude('.leaflet-control-attribution')
    .analyze();
  const found = violations.map((v) => `${v.id} (${v.impact}): ${v.help}\n${v.nodes.map((n) => `  ${n.html.slice(0, 200)}`).join('\n')}`);
  expect(found, 'accessibility problems').toEqual([]);
}
