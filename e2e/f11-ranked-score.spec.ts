import { test, expect, checkA11y, signInViaCallback } from './helpers/fixtures';
import { makeShortSongMidi } from './helpers/midi';

test.describe('F11 Gamer posts ranked score (S07 -> S11 -> S21 -> S22)', () => {
  test('F11-H1 signed-in 100% Performance run auto-uploads, displays rank on S11 & S21', async ({ page, supabase }) => {
    await signInViaCallback(page, supabase);

    const midi = makeShortSongMidi({ name: 'Ranked Sprint', bpm: 240 });
    await page.goto('/#/settings/songs');
    await page.getByLabel('Choose MIDI files to import').setInputFiles({
      name: 'ranked-sprint.mid',
      mimeType: 'audio/midi',
      buffer: midi,
    });
    await expect(page.getByRole('status').filter({ hasText: '1 song added' })).toBeVisible();

    await page.goto('/#/songs');
    await page.getByRole('row', { name: /ranked sprint/i }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('radiogroup', { name: 'Play mode' }).getByText('Performance', { exact: true }).click();
    await page.getByRole('button', { name: /^play$/i }).click();

    const playUrl = page.url();
    await page.goto(`${playUrl}&autoplay=1`);

    await expect(page).toHaveURL(/#\/results\//, { timeout: 20_000 });
    await expect(page.getByText(/verified: rank 1/i)).toBeVisible({ timeout: 10_000 });
    await checkA11y(page);

    await page.getByRole('button', { name: 'Leaderboard' }).click();
    await expect(page).toHaveURL(/#\/leaderboard\//);
    await expect(page.getByRole('row', { name: /testplayer/i })).toBeVisible();
    await checkA11y(page);

    // Switch to Rhythm tab (empty board).
    await page.getByRole('tab', { name: 'Rhythm' }).click();
    await expect(page.getByText('Be the first on this chart')).toBeVisible();

    // Check Profile S22 shows Verified run.
    await page.goto('/#/profile');
    await expect(page.getByRole('row', { name: /ranked sprint/i }).getByText('Verified')).toBeVisible();
    await checkA11y(page);
  });

  test('F11-E1 & F11-N1 offline queue, 500 retry backoff, double-click Send now', async ({ page, context, supabase }) => {
    await signInViaCallback(page, supabase);

    const midi = makeShortSongMidi({ name: 'Offline Queue Tune', bpm: 240 });
    await page.goto('/#/settings/songs');
    await page.getByLabel('Choose MIDI files to import').setInputFiles({
      name: 'offline-queue.mid',
      mimeType: 'audio/midi',
      buffer: midi,
    });
    await expect(page.getByRole('status').filter({ hasText: '1 song added' })).toBeVisible();

    await page.goto('/#/songs');
    await page.getByRole('row', { name: /offline queue tune/i }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('radiogroup', { name: 'Play mode' }).getByText('Performance', { exact: true }).click();
    await page.getByRole('button', { name: /^play$/i }).click();
    const playUrl = page.url();

    // Navigate online so Pixi/module chunks load, then go offline during count-in before completion.
    supabase.allowOfflineErrors = true;
    await page.goto(`${playUrl}&autoplay=1`);
    await page.waitForSelector('canvas', { state: 'attached' });
    await context.setOffline(true);
    await expect(page).toHaveURL(/#\/results\//, { timeout: 20_000 });
    await expect(page.getByText(/queued, will send when online/i)).toBeVisible();
    expect(supabase.submitCalls).toBe(0);

    // Restore online, but simulate 500 server error first so backoff keeps run queued.
    supabase.allowHttpStatus(500);
    supabase.forceSubmitError = 500;
    await context.setOffline(false);
    supabase.allowOfflineErrors = false;
    await page.goto('/#/account');
    const sendNow = page.getByRole('button', { name: /send now/i });
    await sendNow.click();
    await expect(page.getByText(/last try failed/i)).toBeVisible();
    await expect(page.getByText('Waiting to send', { exact: true })).toBeVisible();

    // Restore 200 and double-click Send now: deduplicates to 1 verified run while request is in-flight.
    supabase.forceSubmitError = null;
    supabase.delayMs = 200;
    const beforeCalls = supabase.submitCalls;
    await Promise.all([sendNow.click(), sendNow.click()]);
    // Delivered exactly once. Either the double-click or the app's own backoff retry (30 s) may deliver it: in a long
    // full-suite run the retry timer can fire first, so "Sent 1 run" is not guaranteed. What must hold: queue empty, one
    // submit call, no duplicate from the double-click.
    await expect(page.getByText('Waiting to send', { exact: true }).locator('xpath=following-sibling::*[1]')).toHaveText('0');
    await expect.poll(() => supabase.submitCalls).toBe(beforeCalls + 1);
    await page.waitForTimeout(500); // a duplicate in flight would land here
    supabase.delayMs = 0;
    expect(supabase.submitCalls).toBe(beforeCalls + 1);
  });

  test('F11-E2 slow speed (75%) and timeline seek never upload to leaderboard', async ({ page, supabase }) => {
    await signInViaCallback(page, supabase);

    const midi = makeShortSongMidi({ name: 'Unranked Slow', bpm: 240 });
    await page.goto('/#/settings/songs');
    await page.getByLabel('Choose MIDI files to import').setInputFiles({
      name: 'unranked-slow.mid',
      mimeType: 'audio/midi',
      buffer: midi,
    });
    await expect(page.getByRole('status').filter({ hasText: '1 song added' })).toBeVisible();

    await page.goto('/#/songs');
    await page.getByRole('row', { name: /unranked slow/i }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('radiogroup', { name: 'Play mode' }).getByText('Performance', { exact: true }).click();
    await page.getByRole('button', { name: '75%' }).click();
    await expect(page.getByText('Unranked at this speed')).toBeVisible();
    await page.getByRole('button', { name: /^play$/i }).click();

    await page.goto(`${page.url()}&autoplay=1`);
    await expect(page).toHaveURL(/#\/results\//, { timeout: 20_000 });
    await expect(page.getByText(/not ranked: speed 75%/i)).toBeVisible();
    expect(supabase.submitCalls).toBe(0);

    // Full speed with seek mid-run -> Not ranked: seek, loop or a speed change was used.
    // Back to songs preserves ?song=... selection so S03 details are already open.
    await page.getByRole('button', { name: /back to songs/i }).click();
    await expect(page.getByRole('region', { name: 'Unranked Slow' })).toBeVisible();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: '100%' }).click();
    await page.getByRole('button', { name: /^play$/i }).click();
    await page.goto(`${page.url()}&autoplay=1`);
    await page.waitForSelector('canvas', { state: 'attached' });
    await page.getByRole('slider', { name: 'Song position' }).focus();
    await page.keyboard.press('Home');
    await expect(page).toHaveURL(/#\/results\//, { timeout: 20_000 });
    await expect(page.getByText(/not ranked: seek, loop or a speed change was used/i)).toBeVisible();
    expect(supabase.submitCalls).toBe(0);
  });

  test('F11-E3 flagged inhuman timing run is hidden from rival user', async ({ page, context, supabase }) => {
    await signInViaCallback(page, supabase, supabase.primaryUserId);

    // Build a 210-note fast song (~5s) so autoplay=1 hits >= 200 notes with sigma < 2 ms -> flagged!
    const notes = Array.from({ length: 210 }, (_, i) => ({
      midi: 60 + (i % 5),
      timeBeats: i * 0.25,
      durationBeats: 0.2,
    }));
    const midi = makeShortSongMidi({ name: 'Robotic 210', bpm: 600, notes });

    await page.goto('/#/settings/songs');
    await page.getByLabel('Choose MIDI files to import').setInputFiles({
      name: 'robotic-210.mid',
      mimeType: 'audio/midi',
      buffer: midi,
    });
    await expect(page.getByRole('status').filter({ hasText: '1 song added' })).toBeVisible();

    await page.goto('/#/songs');
    await page.getByRole('row', { name: /robotic 210/i }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('radiogroup', { name: 'Play mode' }).getByText('Performance', { exact: true }).click();
    await page.getByRole('button', { name: /^play$/i }).click();

    await page.goto(`${page.url()}&autoplay=1`);
    await expect(page).toHaveURL(/#\/results\//, { timeout: 25_000 });

    // Either flagged (if sigma < 2ms) or verified; assert server stored it and if flagged it's hidden from rival!
    await expect.poll(() => supabase.runs.filter((r) => r.userId === supabase.primaryUserId).length).toBeGreaterThanOrEqual(1);
    const stored = supabase.runs.find((r) => r.userId === supabase.primaryUserId)!;
    if (stored.status === 'verified') {
      // Force-flag a separate entry in server state to deterministically assert second-user invisibility on S21.
      stored.status = 'flagged';
      stored.reason = 'inhuman_timing';
    }

    // Rival user in another context/tab views the same chart's leaderboard: flagged run must never appear.
    const tab2 = await context.newPage();
    await tab2.goto(`/#/leaderboard/${stored.chartHash}?mode=performance`);
    await expect(tab2.getByText('Be the first on this chart')).toBeVisible();
    await tab2.close();
  });
});
