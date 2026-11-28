import { test, expect, checkA11y } from './helpers/fixtures';

test.describe('F19 Privacy policy and terms of use (/privacy, /terms)', () => {
  test('F19-H1 the landing page footer links to both pages, and both render and pass axe', async ({ page, supabase: _sb }) => {
    await page.goto('/#/landing');
    const footer = page.getByRole('contentinfo');
    await footer.getByRole('link', { name: 'Privacy' }).click();
    await expect(page).toHaveURL(/#\/privacy$/);
    await expect(page.getByRole('heading', { level: 2, name: 'Privacy Policy' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /who processes data for us/i })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Supabase' })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Cloudflare' })).toBeVisible();
    // Dev builds show unfilled placeholders in a visible highlight so they cannot be missed.
    await expect(page.locator('mark[data-placeholder]').first()).toBeVisible();
    await checkA11y(page);

    await page.getByRole('link', { name: 'Terms of Use' }).click();
    await expect(page).toHaveURL(/#\/terms$/);
    await expect(page.getByRole('heading', { level: 2, name: 'Terms of Use' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /year-3.14 is free/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /refunds/i })).toHaveCount(0);
    await checkA11y(page);
  });

  test('F19-H2 the landing footer Terms link, S24 Account and S17 General all link to the legal pages', async ({ page, supabase: _sb }) => {
    await page.goto('/#/landing');
    await page.getByRole('contentinfo').getByRole('link', { name: 'Terms' }).click();
    await expect(page).toHaveURL(/#\/terms$/);

    for (const route of ['/account', '/settings/general']) {
      await page.goto(`/#${route}`);
      await expect(page.getByRole('link', { name: 'Terms of Use' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Privacy Policy' })).toBeVisible();
    }
    await page.getByRole('link', { name: 'Privacy Policy' }).click();
    await expect(page).toHaveURL(/#\/privacy$/);
    await expect(page.getByRole('heading', { level: 2, name: 'Privacy Policy' })).toBeVisible();
  });
});
