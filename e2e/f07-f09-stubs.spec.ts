import { test, expect, checkA11y } from './helpers/fixtures';

test.describe('F07 & F09 Routed stub screens and settings navigation', () => {
  test('F07-E1 Free play (S12), Recorder (S13), and Store (S19) load cleanly and pass axe', async ({ page, supabase: _sb }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /free play/i }).click();
    await expect(page).toHaveURL(/#\/free-play$/);
    await expect(page.getByText(/free play \(s12\)/i)).toBeVisible();
    await checkA11y(page);

    await page.goto('/#/free-play/record');
    await expect(page.getByText(/recorder \(s13\)/i)).toBeVisible();
    await checkA11y(page);
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page).toHaveURL(/#\/free-play$/);

    await page.goto('/#/store');
    await expect(page.getByRole('heading', { name: 'Free song packs', level: 1 })).toBeVisible();
    await checkA11y(page);
  });

  test('F09-H1 Settings sub-navigation reaches Sound (S16) and General (S17) cleanly', async ({ page, supabase: _sb }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /settings/i }).click();
    await expect(page).toHaveURL(/#\/settings\/devices/);

    await page.getByRole('link', { name: 'Sound' }).click();
    await expect(page).toHaveURL(/#\/settings\/sound/);
    await expect(page.getByText(/sound \(s16\)/i)).toBeVisible();
    await checkA11y(page);

    await page.getByRole('link', { name: 'General' }).click();
    await expect(page).toHaveURL(/#\/settings\/general/);
    await expect(page.getByText(/general settings \(s17\)/i)).toBeVisible();
    await checkA11y(page);

    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/#\/$/);
  });
});
