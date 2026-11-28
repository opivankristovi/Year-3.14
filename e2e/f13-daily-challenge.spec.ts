import { test, expect, checkA11y, signInViaCallback } from './helpers/fixtures';

test.describe('F13 Daily challenge (S23)', () => {
  test('F13-H1 S01 card -> S23 daily song & reset time -> play ranked -> S23 shows bestToday', async ({ page, supabase }) => {
    test.setTimeout(60_000);
    await signInViaCallback(page, supabase);

    await page.goto('/');
    await expect(page.getByRole('button', { name: /daily challenge/i })).toContainText('Twinkle Twinkle Little Star');
    await page.getByRole('button', { name: /daily challenge/i }).click();
    await expect(page).toHaveURL(/#\/daily/);

    await expect(page.getByText('Twinkle Twinkle Little Star')).toBeVisible();
    await expect(page.getByText(/new challenge at/i)).toBeVisible();
    await expect(page.getByRole('table')).toBeVisible();
    await checkA11y(page);

    // Click Play -> S04 preset=ranked -> S07 autoplay -> S11 -> back to /daily shows played state.
    await page.getByRole('region', { name: 'Daily challenge' }).getByRole('button', { name: /^play$/i }).click();
    await expect(page).toHaveURL(/#\/song\/ks-twinkle\/setup\?preset=ranked/);
    await page.getByRole('button', { name: /^play$/i }).click();

    await page.goto(`${page.url()}&autoplay=1`);
    await expect(page).toHaveURL(/#\/results\//, { timeout: 45_000 });

    await page.goto('/#/daily');
    await expect(page.getByText(/your best today/i)).toBeVisible();
    await expect(page.getByRole('region', { name: 'Daily challenge' }).getByRole('button', { name: 'Play again' })).toBeVisible();
  });

  test('F13-E1 offline, empty challenge, and 500 error recovery on S23', async ({ page, context, supabase }) => {
    await page.goto('/#/daily');
    await expect(page.getByText('Twinkle Twinkle Little Star')).toBeVisible();

    // Offline state (S23 automatically reloads on window 'online').
    supabase.allowOfflineErrors = true;
    await context.setOffline(true);
    await expect(page.getByText("Today's challenge needs a connection.")).toBeVisible();
    await context.setOffline(false);
    await expect(page.getByText('Twinkle Twinkle Little Star')).toBeVisible();
    supabase.allowOfflineErrors = false;

    // Empty state (no challenge yet today).
    supabase.daily = null;
    await page.reload();
    await expect(page.getByText('No challenge yet today')).toBeVisible();

    // 500 error state + Try again recovery.
    supabase.allowHttpStatus(500);
    supabase.forceDailyError = 500;
    await page.getByRole('button', { name: 'Check again' }).click();
    await expect(page.getByText("Today's challenge could not be loaded")).toBeVisible();

    supabase.forceDailyError = null;
    supabase.daily = { day: new Date().toISOString().slice(0, 10), chartHash: 'c60844308fe656527882af2ca7a06381a1d9469695366efcce97652e1e50b943', mode: 'performance' };
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByText('Twinkle Twinkle Little Star')).toBeVisible();
  });
});
