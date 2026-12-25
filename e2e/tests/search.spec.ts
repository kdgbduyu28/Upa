import { broken } from '../backend';
import { day, expect, expectKeepsFocus, seen, test } from '../fixtures';

const studio = /^Lantern studio by the creek/;
const house = /^Blue door house on the hill/;
const room = /^Quiet room near the market/;

test('finds stays by words, city and filters', async ({ page, backend }) => {
  await page.goto('/stays');
  const card = page.getByRole('link', { name: studio });
  await expect(card).toHaveAccessibleName(
    'Lantern studio by the creek, Sample Village, Makati, Condo, Studio, 2 guests, ₱2,000 a night, rated 4.80 out of 5, instant book',
  );
  await expect(page.getByRole('status').filter({ hasText: '3 stays' })).toBeVisible();

  await page.getByRole('button', { name: 'Baguio', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: '1 stay' })).toBeVisible();
  await expect(page.getByRole('link', { name: house })).toBeVisible();
  await expect(card).toHaveCount(0);
  await page.getByRole('button', { name: 'All cities' }).click();
  await expect(card).toBeVisible();

  await page.getByLabel('Search', { exact: true }).fill('quiet');
  await expect(card).toHaveCount(0);
  await expect(page.getByRole('link', { name: room })).toBeVisible();
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(card).toBeVisible();

  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  const filters = page.getByRole('dialog', { name: 'Filters' });
  await filters.getByRole('button', { name: 'House', exact: true }).click();
  await filters.getByRole('button', { name: 'Up to ₱5,000' }).click();
  await filters.getByRole('button', { name: 'Show 1 stay' }).click();
  await expect(filters).toHaveCount(0);
  await expect(page.getByRole('link', { name: house })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Filters · 2' })).toBeVisible();
  expect(backend.sent('rpc/search_stays').at(-1)).toMatchObject({ p_kinds: ['house'], p_max_price: 5000 });
});

test('dates and guests go into the search and on to the stay', async ({ page, backend }) => {
  await page.goto('/stays');
  await page.getByRole('button', { name: 'Any dates' }).click();
  const when = page.getByRole('dialog', { name: 'When and who' });
  await day(page, 'December 30, 2026').click();
  await day(page, 'January 2, 2027').click();
  await when.getByRole('button', { name: 'More Guests' }).click();
  await when.getByRole('button', { name: 'Done' }).click();

  await expect(page.getByRole('button', { name: 'Dec 30 – Jan 2' })).toBeVisible();
  await expect.poll(() => backend.sent('rpc/search_stays').at(-1)).toMatchObject({ p_check_in: '2026-12-30', p_check_out: '2027-01-02', p_guests: 2 });
  await page.getByRole('link', { name: studio }).click();
  await expect(page).toHaveURL('/stays/1?in=2026-12-30&out=2027-01-02&guests=2');
  await expect(seen(page, 'Check-in Dec 30, 2026')).toBeVisible();
});

test('every stay on the map is in the list, and opens from either', async ({ page }) => {
  await page.goto('/stays');
  const map = page.getByRole('region', { name: /^Map of these stays/ });
  for (const name of ['Lantern studio by the creek', 'Blue door house on the hill', 'Quiet room near the market']) {
    await expect(page.getByRole('link', { name: new RegExp(`^${name}`) })).toBeVisible();
    await expect(map.getByRole('button', { name: new RegExp(`^${name}, ₱[\\d,]+ a night$`) })).toBeAttached();
  }

  // Leaflet alone would ignore the key.
  const marker = map.getByRole('button', { name: studio });
  await marker.focus();
  await marker.press('Enter');
  await expect(page).toHaveURL('/stays/1');
});

test('the filters keep the focus, and give it back', async ({ page }) => {
  await page.goto('/stays');
  const open = page.getByRole('button', { name: 'Filters', exact: true });
  await open.press('Enter');
  await expectKeepsFocus(page, 'Filters');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(open).toBeFocused();
});

test('says when nothing matches, and when the search fails', async ({ page, backend }) => {
  await page.goto('/stays?q=nowhere');
  await expect(seen(page, /^No stays match/)).toBeVisible();

  const answer = backend.rpc.search_stays;
  backend.rpc.search_stays = broken;
  await page.goto('/stays');
  const alert = page.getByRole('alert').filter({ hasText: 'The sample database is down' });
  await expect(alert).toBeVisible();
  await expect(seen(page, /^No stays match/)).toHaveCount(0);

  backend.rpc.search_stays = answer;
  await alert.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('link', { name: studio })).toBeVisible();
});

test('a link with dates that make no sense still opens', async ({ page, backend }) => {
  await page.goto('/stays?in=soon&out=2026-02-31&guests=many');
  await expect(page.getByRole('link', { name: studio })).toBeVisible();
  expect(backend.sent('rpc/search_stays').at(-1)).toMatchObject({ p_check_in: null, p_check_out: null, p_guests: 1 });
});
