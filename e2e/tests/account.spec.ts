import { broken } from '../backend';
import { expect, seen, signIn, test } from '../fixtures';
import { guest, password } from '../sample';

test('a wrong password is announced, and the right one goes in', async ({ page }) => {
  await page.goto('/sign-in');
  await expect(page.getByRole('heading', { name: 'Welcome back', level: 1 })).toBeVisible();
  await page.getByLabel('Email', { exact: true }).fill(guest.email);
  await page.getByLabel('Password', { exact: true }).fill('not-the-password');
  await page.getByLabel('Password', { exact: true }).press('Enter');
  await expect(page.getByRole('alert')).toContainText('Invalid login credentials');

  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Password', { exact: true }).press('Enter');
  await expect(page.getByRole('link', { name: 'Account', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Trips' })).toBeVisible();
});

test('signing in to book comes back to the same dates', async ({ page }) => {
  await page.goto('/stays/1?in=2026-12-30&out=2027-01-02&guests=2');
  await page.getByRole('button', { name: 'Sign in to book' }).click();
  await page.getByLabel('Email', { exact: true }).fill(guest.email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Password', { exact: true }).press('Enter');
  await expect(page).toHaveURL('/stays/1?in=2026-12-30&out=2027-01-02&guests=2');
  await expect(page.getByRole('button', { name: 'Book now' })).toBeEnabled();
});

test('a sign-in link cannot lead to another site', async ({ page }) => {
  await page.goto('/sign-in?next=//outside.example/');
  await page.getByLabel('Email', { exact: true }).fill(guest.email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Password', { exact: true }).press('Enter');
  await expect(page).toHaveURL('/');
});

test('hosting is not turned on when saving fails', async ({ page, backend }) => {
  backend.writes['PATCH profiles'] = broken;
  await signIn(page, guest, '/account');
  await page.getByRole('button', { name: 'Become a host' }).click();
  await expect(page.getByRole('alert')).toContainText('The sample database is down');
  await expect(page).toHaveURL('/account');
});

test.describe('trips', () => {
  test('need an account', async ({ page }) => {
    await page.goto('/trips');
    await expect(page).toHaveURL(/\/sign-in\?next=(\/|%2F)trips$/);
  });

  test('are sorted by where they stand, and can be cancelled', async ({ page, backend }) => {
    const coming = backend.addBooking({ stay: 1, from: '2027-01-08', to: '2027-01-10', status: 'confirmed', guests: 2 });
    backend.addBooking({ stay: 2, from: '2026-12-28', to: '2026-12-31', status: 'pending' }); // check-in was yesterday
    backend.addBooking({ stay: 3, from: '2026-12-01', to: '2026-12-03', status: 'completed' });
    await signIn(page, guest, '/trips');

    await expect(seen(page, 'Makati · Jan 8 – 10 · 2 guests')).toBeVisible();
    await expect(seen(page, 'Not answered in time')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Past stays' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Your rating' })).toBeVisible();

    await page.getByRole('button', { name: 'Cancel booking' }).click();
    await expect(seen(page, 'No trips planned yet.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Cancel booking' })).toHaveCount(0);
    expect(backend.sent('rpc/set_booking_status')).toEqual([{ p_booking: coming.id, p_status: 'cancelled' }]);
  });

  test('that cannot be loaded are not called none', async ({ page, backend }) => {
    backend.tables.bookings = broken;
    await signIn(page, guest, '/trips');
    const alert = page.getByRole('alert').filter({ hasText: 'The sample database is down' });
    await expect(alert).toBeVisible();
    await expect(seen(page, 'No trips planned yet.')).toHaveCount(0);

    backend.tables.bookings = () => [];
    await alert.getByRole('button', { name: 'Retry' }).click();
    await expect(seen(page, 'No trips planned yet.')).toBeVisible();
  });
});
