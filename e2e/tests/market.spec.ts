import { broken, Reply } from '../backend';
import { expect, seen, test } from '../fixtures';

test('figures follow the city, the offer and the type', async ({ page, backend }) => {
  await page.goto('/market');
  await expect(page.getByRole('heading', { name: 'Condos for rent in Makati', level: 2 })).toBeVisible();
  await expect(seen(page, '₱35,000/mo')).toBeVisible();
  await expect(seen(page, '+2.9% vs last month')).toBeVisible();
  await expect(seen(page, /1,234 listings seen/)).toBeVisible();

  await page.getByRole('group', { name: 'City' }).getByRole('button', { name: 'Cebu City' }).click();
  await expect(page.getByRole('heading', { name: 'Condos for rent in Cebu City' })).toBeVisible();
  await expect(seen(page, '₱24,000/mo')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cebu City', exact: true })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('group', { name: 'Type' }).getByRole('button', { name: 'Townhouse' }).click();
  await expect(page.getByRole('heading', { name: 'Townhouses for rent in Cebu City' })).toBeVisible();

  // There are no townhouses to buy, so the type falls back to one on the list.
  await page.getByRole('button', { name: 'Buy', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Condos for sale in Cebu City' })).toBeVisible();
  await expect(seen(page, '₱5,100,000')).toBeVisible();
  await expect.poll(() => backend.sent('rpc/market_snapshot').at(-1)).toEqual({ p_city: 'cebu-city', p_offer: 'sale', p_kind: 'condo', p_beds: -1 });
});

test('the trend chart says its figures in words', async ({ page }) => {
  await page.goto('/market');
  const chart = page.getByRole('img', { name: /^Median by month\./ });
  await expect(chart).toHaveAccessibleName(/Oct 2026: ₱33,000, .*Dec 2026: ₱35,000, middle half ₱28,000 to ₱49,000, 42 listings/);
});

test('one city’s figures never sit under another city’s name', async ({ page, backend }) => {
  await page.goto('/market');
  await expect(seen(page, '₱35,000/mo')).toBeVisible();

  const release = backend.hold('rpc/market_snapshot');
  await page.getByRole('button', { name: 'Cebu City', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Condos for rent in Cebu City' })).toBeVisible();
  await expect(seen(page, '₱35,000/mo')).toHaveCount(0);
  release();
  await expect(seen(page, '₱24,000/mo')).toBeVisible();
});

test('says when there are no figures, and when they cannot be loaded', async ({ page, backend }) => {
  const answer = backend.rpc.market_snapshot;
  backend.rpc.market_snapshot = () => [];
  await page.goto('/market');
  await expect(seen(page, /^Not enough listings for this combination yet/)).toBeVisible();

  backend.rpc.market_snapshot = broken;
  await page.getByRole('button', { name: 'Cebu City', exact: true }).click();
  const alert = page.getByRole('alert').filter({ hasText: 'The sample database is down' });
  await expect(alert).toBeVisible();

  backend.rpc.market_snapshot = answer;
  await alert.getByRole('button', { name: 'Retry' }).click();
  await expect(seen(page, '₱24,000/mo')).toBeVisible();
  await expect(alert).toHaveCount(0);
});

test.describe('rent check', () => {
  test('ranks a rent, and drops the verdict when an answer changes', async ({ page, backend }) => {
    await page.goto('/market?beds=0');
    await page.getByRole('button', { name: 'Check a rent' }).click();
    await expect(page.getByRole('heading', { name: 'Is this rent fair?', level: 1 })).toBeVisible();
    // A studio is no bedrooms, not one.
    await expect(page.getByRole('button', { name: 'Studio', exact: true })).toHaveAttribute('aria-pressed', 'true');

    const check = page.getByRole('button', { name: 'Check', exact: true });
    await expect(check).toBeDisabled();
    await page.getByLabel('Monthly rent (₱)', { exact: true }).fill('40,000');
    await check.click();
    await expect(page.getByRole('heading', { name: 'On the high side' })).toBeVisible();
    await expect(page.getByRole('img', { name: /^Yours is ₱40,000\. The middle half of listings is ₱28,000 to ₱49,000/ })).toBeVisible();
    expect(backend.sent('rpc/rent_check')).toEqual([{ p_city: 'makati', p_kind: 'condo', p_beds: 0, p_sqm: null, p_price: 40000 }]);

    await page.getByLabel('Monthly rent (₱)', { exact: true }).fill('30,000');
    await expect(page.getByRole('heading', { name: 'On the high side' })).toHaveCount(0);
  });

  test('explains a rent it cannot check, and an error', async ({ page, backend }) => {
    backend.rpc.rent_check = () => new Reply(400, { code: '22023', message: 'That did not work', hint: null, details: null });
    await page.goto('/market/check');
    const rent = page.getByLabel('Monthly rent (₱)', { exact: true });
    await rent.fill('12');
    await expect(rent).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('alert')).toHaveText('Enter a monthly rent between ₱1,000 and ₱5,000,000');

    await rent.fill('12000');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await rent.press('Enter');
    await expect(page.getByRole('alert')).toContainText('That did not work');
  });
});
