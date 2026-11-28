import { test, expect, checkA11y } from './helpers/fixtures';

test.describe('F12 Calibrate latency (S20)', () => {
  test('F12-H1 happy path: tap along -> offset/jitter result -> fine-tune -> save updates S14', async ({ page, supabase: _sb }) => {
    test.setTimeout(45_000);
    await page.goto('/#/calibrate');
    await checkA11y(page);

    await page.getByRole('button', { name: /^start$/i }).click();
    await expect(page.getByText('Tap along on every beat', { exact: true })).toBeVisible();

    // Count-in is 4 beats (2400 ms) + 600 ms lead = 3000 ms; then tap steadily every ~600 ms for 12 beats.
    await page.waitForTimeout(3000);
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Space');
      await page.waitForTimeout(590);
    }

    await expect(page.getByText('Taps used')).toBeVisible({ timeout: 15_000 });
    await checkA11y(page);

    // Fine-tune slider +5 ms then Save.
    const slider = page.getByRole('slider', { name: 'Fine-tune' });
    await slider.focus();
    await page.keyboard.press('ArrowRight');

    await page.getByRole('button', { name: /^save$/i }).click();
    await expect(page.getByText('Saved', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Back to devices' }).click();
    await expect(page).toHaveURL(/#\/settings\/devices/);
    await expect(page.getByText(/calibrated/i).last()).toBeVisible();
  });

  test('F12-E1 too few taps retry, Cancel button, Space on focused Cancel, and Escape while running', async ({ page, supabase: _sb }) => {
    await page.goto('/#/calibrate');
    await page.getByRole('button', { name: /^start$/i }).click();
    await expect(page.getByText('Tap along on every beat', { exact: true })).toBeVisible();

    // Focusing Cancel and pressing Space must activate Cancel (not record a tap!).
    const cancelBtn = page.getByRole('button', { name: 'Cancel' });
    await cancelBtn.focus();
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: /^start$/i })).toBeVisible();

    // Pressing Escape while calibration is running should cancel calibration cleanly on S20.
    await page.getByRole('button', { name: /^start$/i }).click();
    await expect(page.getByText('Tap along on every beat', { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/#\/calibrate/);
    await expect(page.getByRole('button', { name: /^start$/i })).toBeVisible();

    // Let calibration finish with 0 taps -> tooFew alert -> Retry returns to Ready.
    await page.getByRole('button', { name: /^start$/i }).click();
    await expect(page.getByRole('main').getByRole('alert')).toContainText(/only 0 of 16 taps/i, { timeout: 20_000 });
    await page.getByRole('button', { name: /try again/i }).click();
    await expect(page.getByRole('button', { name: /^start$/i })).toBeVisible();
  });
});
