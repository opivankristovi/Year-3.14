import { test, expect, checkA11y } from './helpers/fixtures';

test.describe('F08 Free app: nothing is locked, nothing is for sale', () => {
  test('F08-H1 no unlock, price or licence UI anywhere, and the old /unlock route is gone', async ({ page, supabase: _sb }) => {
    const gone = /unlock the full version|unlock to play|full version|free tier|€\s?\d|enter (a|your) (licen[cs]e )?key|activate/i;
    for (const route of ['/', '/songs', '/account', '/settings/general', '/landing']) {
      await page.goto(`/#${route}`);
      await expect(page.getByRole('main').or(page.locator('body')).first()).toBeVisible();
      await expect(page.locator('body')).not.toContainText(gone);
    }

    await page.goto('/#/unlock');
    await expect(page.locator('body')).not.toContainText(/unlock the full version|enter (a|your) (licen[cs]e )?key|€\s?\d/i);
    await expect(page.getByRole('button', { name: /activate/i })).toHaveCount(0);
  });

  test('F08-H2 a formerly premium song (Canon in D) opens from the list and Play is enabled', async ({ page, supabase: _sb }) => {
    await page.goto('/#/songs');
    await page.getByRole('row', { name: /canon in d/i }).click();
    const cont = page.getByRole('button', { name: 'Continue' });
    await expect(cont).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Preview' })).toBeEnabled();
    await cont.click();

    await expect(page).toHaveURL(/#\/song\/[^/]+\/setup/);
    await expect(page.getByRole('heading', { name: /canon in d/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /^play$/i })).toBeEnabled();
    await checkA11y(page);
  });
});
