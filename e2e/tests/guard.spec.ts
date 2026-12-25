import { expect, test } from '../fixtures';

test('a request to any other host is stopped and noticed', async ({ page, backend }) => {
  await page.goto('/about');
  await expect(page.getByRole('heading', { name: 'About the data', level: 1 })).toBeVisible();
  const reached = await page.evaluate(() => fetch('https://outside.example/', { mode: 'no-cors' }).then(() => true, () => false));
  expect(reached).toBe(false);
  // Taken off the list, so the check after every test does not fail this one.
  expect(backend.blocked.splice(0)).toEqual(['GET https://outside.example/']);
});
