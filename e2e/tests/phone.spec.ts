import { day, expect, expectAccessible, expectKeepsFocus, seen, signIn, test } from '../fixtures';
import { guest } from '../sample';

test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

test('from the menu to a booking on a phone', async ({ page, backend }) => {
  const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

  await signIn(page, guest);
  await fits();
  const open = page.getByRole('button', { name: 'Menu', exact: true });
  await open.press('Enter');
  await expectKeepsFocus(page, 'Menu');
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
  await open.tap();
  await page.getByRole('dialog', { name: 'Menu' }).getByRole('link', { name: 'Stays', exact: true }).tap();

  // One thing at a time: the list first, the map on request.
  const card = page.getByRole('link', { name: /^Lantern studio by the creek/ });
  const map = page.getByRole('region', { name: /^Map of these stays/ });
  await expect(card).toBeVisible();
  await expect(map).toHaveCount(0);
  await page.getByRole('button', { name: 'Map', exact: true }).tap();
  await expect(map).toBeVisible();
  await expect(card).toHaveCount(0);
  await page.getByRole('button', { name: 'List', exact: true }).tap();
  await fits();
  await card.tap();

  await day(page, 'December 30, 2026').tap();
  await day(page, 'December 31, 2026').tap();
  await expect(seen(page, '₱2,600')).toBeVisible();
  await fits();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Book now' }).tap();
  await expect(page.getByRole('status').filter({ hasText: "You're booked!" })).toBeVisible();
  await fits();
  expect(backend.sent('rpc/book_stay')).toHaveLength(1);
});
