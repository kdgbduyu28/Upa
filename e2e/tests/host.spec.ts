import { broken, Reply } from '../backend';
import { day, expect, seen, signIn, test } from '../fixtures';
import { guest, host } from '../sample';

test('a host answers a request', async ({ page, backend }) => {
  const asked = backend.addBooking({ stay: 2, from: '2026-12-30', to: '2026-12-31', status: 'pending', guests: 1, note: 'Quiet, please' });
  backend.addBooking({ stay: 1, from: '2027-01-08', to: '2027-01-10', status: 'confirmed' });
  await signIn(page, host, '/host');

  await expect(seen(page, 'Sample Guest · 1 guest')).toBeVisible();
  await expect(seen(page, 'Dec 30 – 31 · 1 night · Blue door house on the hill')).toBeVisible();
  await expect(seen(page, '2 nights across 3 places')).toBeVisible();

  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(seen(page, 'No requests right now.')).toBeVisible();
  await expect(seen(page, '3 nights across 3 places')).toBeVisible();
  expect(backend.sent('rpc/set_booking_status')).toEqual([{ p_booking: asked.id, p_status: 'confirmed' }]);
});

test('a dashboard that cannot load does not say there are no stays', async ({ page, backend }) => {
  backend.tables.bookings = broken;
  await signIn(page, host, '/host');
  await expect(page.getByRole('alert').filter({ hasText: 'The sample database is down' })).toBeVisible();
  await expect(seen(page, 'No confirmed stays coming up.')).toHaveCount(0);
});

test('someone who does not host is sent to their account', async ({ page }) => {
  await signIn(page, guest, '/host');
  await expect(seen(page, "You're not hosting yet")).toBeVisible();
});

test('edits a place, decimals included', async ({ page, backend }) => {
  backend.writes['PATCH stays'] = () => new Reply(204);
  await signIn(page, host, '/host');
  await page.getByRole('link', { name: /Lantern studio by the creek/ }).click();
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Lantern studio by the creek');

  const area = page.getByLabel('Floor area (m², optional)');
  await area.fill('');
  await area.pressSequentially('35.5');
  await expect(area).toHaveValue('35.5');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
  expect(backend.sent('PATCH stays')).toEqual([expect.objectContaining({
    floor_sqm: 35.5, nightly_php: 2000, bedrooms: 0,
    location: 'SRID=4326;POINT(121.0235 14.5525)', // the real spot, not the approximate one
  })]);
});

test('blocking dates that are taken says why', async ({ page, backend }) => {
  backend.rpc.block_dates = () =>
    new Reply(400, { code: 'P0001', message: 'Those dates overlap a booking or another block', hint: 'dates_taken', details: null });
  await signIn(page, host, '/host/stays/1');
  await day(page, 'December 30, 2026').click();
  await day(page, 'January 2, 2027').click();
  await page.getByRole('button', { name: 'Block these dates' }).click();
  await expect(page.getByRole('alert')).toContainText('Those dates overlap a booking or another block');
  expect(backend.sent('rpc/block_dates')).toEqual([{ p_stay: 1, p_from: '2026-12-30', p_to: '2027-01-02', p_note: '' }]);
});

test('a delete that fails is reported', async ({ page, backend }) => {
  backend.writes['DELETE stays'] = broken;
  await signIn(page, host, '/host/stays/1');
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Delete for good' }).click();
  await expect(page.getByRole('alert')).toContainText('The sample database is down');
  await expect(page).toHaveURL('/host/stays/1');
});

test('deleting a place asks first', async ({ page, backend }) => {
  backend.writes['DELETE stays'] = () => new Reply(204);
  await signIn(page, host, '/host/stays/1');
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(seen(page, /can’t be undone/)).toBeVisible();
  await page.getByRole('button', { name: 'Keep it' }).click();
  await expect(seen(page, /can’t be undone/)).toHaveCount(0);
  expect(backend.sent('DELETE stays')).toEqual([]);

  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Delete for good' }).click();
  await expect(page).toHaveURL('/host');
  expect(backend.sent('DELETE stays')).toHaveLength(1);
});
