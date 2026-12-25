import { broken } from '../backend';
import { day, expect, seen, signIn, test } from '../fixtures';
import { guest } from '../sample';

const newYear = '/stays/1?in=2026-12-30&out=2027-01-02&guests=2';

test('a listing shows what it offers, and what others said', async ({ page }) => {
  await page.goto('/stays/1');
  await expect(page.getByRole('heading', { name: 'Lantern studio by the creek', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Condo hosted by Sample Host' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Rated 4.80 out of 5, 5 reviews' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Map of the approximate area' })).toBeVisible();
  await expect(seen(page, 'A made-up review.')).toBeVisible();
  // Written on 1 December in Manila, though still November in UTC.
  await expect(seen(page, 'Dec 2026')).toHaveCount(2); // the calendar's month, and the review
  await expect(seen(page, 'Hosting since Dec 2026')).toBeVisible();
  await expect(seen(page, 'Nov 2026')).toHaveCount(0);

  // 1:30 in the morning in Manila: the 29th is today, whatever UTC says.
  await expect(day(page, 'December 28, 2026')).toHaveAccessibleName(/, past$/);
  await expect(day(page, 'December 29, 2026')).toHaveAccessibleName(/, ₱2,000$/);
  await expect(day(page, 'December 31, 2026')).toHaveAccessibleName(/, ₱3,000 New Year$/);
});

test('the exact spot shows only with a confirmed booking', async ({ page, backend }) => {
  const area = page.getByRole('region', { name: 'Map of the approximate area' });
  const exact = page.getByRole('region', { name: 'Map with the exact spot' });
  const pin = (map: typeof area) => map.locator('.leaflet-marker-icon');

  await page.goto('/stays/1');
  await expect(area.locator('.leaflet-overlay-pane path')).toHaveCount(1); // a circle
  await expect(pin(area)).toHaveCount(0);
  await expect(seen(page, /somewhere in this circle, not in the middle of it/)).toBeVisible();

  const booking = backend.addBooking({ stay: 1, from: '2027-01-08', to: '2027-01-10', status: 'pending' });
  await signIn(page, guest, '/stays/1');
  await expect(area).toBeVisible();
  await expect(exact).toHaveCount(0);

  booking.status = 'confirmed';
  await page.reload();
  await expect(pin(exact)).toHaveCount(1);
  await expect(area).toHaveCount(0);
  await expect(seen(page, /exact spot, shown because you have a booking here/)).toBeVisible();

  booking.status = 'cancelled';
  await page.reload();
  await expect(area).toBeVisible();
  await expect(exact).toHaveCount(0);
});

test('a stay that does not exist says so', async ({ page }) => {
  await page.goto('/stays/999');
  await expect(seen(page, "This stay doesn't exist or isn't published.")).toBeVisible();
});

test('picks dates with the mouse, prices each night and books', async ({ page, backend }) => {
  await signIn(page, guest, '/stays/1');
  await expect(seen(page, /^Pick dates to see the price/)).toBeVisible();
  const book = page.getByRole('button', { name: 'Book now' });
  await expect(book).toBeDisabled();

  await day(page, 'December 30, 2026').click();
  await page.getByRole('button', { name: 'Next month' }).click();
  await day(page, 'January 2, 2027').click();

  await expect(seen(page, '₱3,000 × 1 night (New Year)')).toBeVisible();
  await expect(seen(page, '₱500')).toBeVisible();
  await expect(seen(page, '₱350')).toBeVisible();
  await expect(seen(page, '₱7,850')).toBeVisible(); // 2,000 + 3,000 + 2,000 + 500 + 5%

  await page.getByRole('button', { name: 'More Guests' }).click();
  await expect(page.getByRole('button', { name: 'More Guests' })).toBeDisabled(); // sleeps two
  await page.getByLabel('Message to the host (optional)').fill('Arriving late');
  await book.click();

  await expect(page.getByRole('status').filter({ hasText: "You're booked!" })).toContainText('Lantern studio by the creek, Dec 30 – Jan 2.');
  expect(backend.sent('rpc/book_stay')).toEqual([
    { p_stay: 1, p_check_in: '2026-12-30', p_check_out: '2027-01-02', p_guests: 2, p_note: 'Arriving late' },
  ]);
});

test('picks dates by keyboard, across the end of the year', async ({ page }) => {
  await page.goto('/stays/1');
  const today = day(page, 'December 29, 2026');
  await expect(today).toHaveAccessibleName(/₱2,000/);
  await today.focus();
  await page.keyboard.press('ArrowLeft'); // no way into the past
  await expect(today).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(day(page, 'December 30, 2026')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(seen(page, 'Check-in Dec 30, 2026')).toBeVisible();

  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(day(page, 'January 1, 2027')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(day(page, 'January 2, 2027')).toBeFocused();
  await page.keyboard.press('Space');
  await expect(seen(page, 'Check-out Jan 2, 2027')).toBeVisible();
  await expect(day(page, 'January 2, 2027')).toHaveAttribute('aria-selected', 'true');
  await expect(seen(page, '₱7,850')).toBeVisible();
});

test('taken nights cannot be picked, but their first day can be the check-out', async ({ page }) => {
  await page.goto('/stays/1?in=2027-01-02&out=2027-01-03');
  const taken = day(page, 'January 4, 2027');
  await expect(taken).toHaveAccessibleName(/, booked$/);
  await expect(taken).toHaveAttribute('aria-disabled', 'true');

  await day(page, 'January 2, 2027').click();
  await expect(taken).toHaveAccessibleName(/, booked, check-out only$/);
  await expect(day(page, 'January 5, 2027')).toHaveAttribute('aria-disabled', 'true');
  await taken.click();
  await expect(seen(page, 'Check-out Jan 4, 2027')).toBeVisible();
  await expect(seen(page, '₱2,000 × 2 nights')).toBeVisible();
});

test('someone else takes the nights first', async ({ page, backend }) => {
  await signIn(page, guest, newYear);
  const book = page.getByRole('button', { name: 'Book now' });
  await expect(book).toBeEnabled();

  backend.taken.push({ stay: 1, from: '2026-12-31', to: '2027-01-01', status: 'booked' });
  await book.click();
  await expect(page.getByRole('alert').filter({ hasText: 'Someone just booked some of those nights.' })).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: 'Some of these nights are taken.' })).toBeVisible();
  await expect(day(page, 'December 31, 2026')).toHaveAccessibleName(/, booked/);
  await expect(book).toBeDisabled();
});

test('a stay shorter than the minimum cannot be booked', async ({ page }) => {
  await signIn(page, guest, '/stays/2?in=2026-12-30&out=2026-12-31');
  await expect(page.getByRole('status').filter({ hasText: 'This stay needs at least 2 nights.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Request to book' })).toBeDisabled();
});

test('the price of other dates is never shown or bookable', async ({ page, backend }) => {
  await signIn(page, guest, newYear);
  const book = page.getByRole('button', { name: 'Book now' });
  await expect(seen(page, '₱7,850')).toBeVisible();

  const release = backend.hold('rpc/quote_stay');
  await day(page, 'December 29, 2026').click();
  await day(page, 'December 30, 2026').click();
  await expect(seen(page, 'Working out the price…')).toBeVisible();
  await expect(seen(page, '₱7,850')).toHaveCount(0);
  await expect(book).toBeDisabled();
  release();
  await expect(seen(page, '₱2,600')).toBeVisible();
  await expect(book).toBeEnabled();
});

test('a price that cannot be worked out can be asked for again', async ({ page, backend }) => {
  const answer = backend.rpc.quote_stay;
  backend.rpc.quote_stay = broken;
  await signIn(page, guest, newYear);
  const alert = page.getByRole('alert').filter({ hasText: 'The sample database is down' });
  await expect(alert).toBeVisible();
  await expect(page.getByRole('button', { name: 'Book now' })).toBeDisabled();
  backend.rpc.quote_stay = answer;
  await alert.getByRole('button', { name: 'Retry' }).click();
  await expect(seen(page, '₱7,850')).toBeVisible();
});

test('a link with past dates or too many guests is put right', async ({ page }) => {
  await page.goto('/stays/1?in=2026-12-28&out=2026-12-31&guests=9');
  await expect(seen(page, 'Pick check-in')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Guests' })).toContainText('2');
});
