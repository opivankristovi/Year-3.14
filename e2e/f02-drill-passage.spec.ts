import { test, expect, checkA11y } from './helpers/fixtures';

test.describe('F02 Drill a hard passage', () => {
  test('F02-H1 timeline seek, bookmark, loop bounds, speed stepper, labels popover', async ({ page, supabase: _sb }) => {
    test.setTimeout(90_000);
    await page.goto('/#/play/ks-ode?mode=rhythm&hand=both&speed=100');
    await page.waitForSelector('canvas', { state: 'attached' });
    const toolbar = page.getByRole('toolbar', { name: 'Playback controls' });
    await expect(toolbar).toBeVisible();

    // Pause once ready so controls stay visible and deterministic (Space works even if auto-hide triggered).
    await page.keyboard.press('Space');
    await expect(toolbar.getByRole('button', { name: 'Play' })).toBeVisible();

    // Seek forward on timeline via keyboard arrow on the slider.
    const positionSlider = page.getByRole('slider', { name: 'Song position' });
    await positionSlider.focus();
    await page.keyboard.press('ArrowRight');
    const afterSeek = Number(await positionSlider.getAttribute('aria-valuenow'));
    expect(afterSeek).toBeGreaterThan(0);

    // Add bookmark at current position.
    await toolbar.getByRole('button', { name: 'Add bookmark here' }).click();

    // Set loop start & end, then verify loop handles and toggle.
    await toolbar.getByRole('button', { name: /loop start/i }).click();
    await positionSlider.focus();
    await page.keyboard.press('ArrowRight');
    await toolbar.getByRole('button', { name: /loop end/i }).click();

    await expect(page.getByRole('slider', { name: 'Loop start' })).toBeVisible();
    await expect(page.getByRole('slider', { name: 'Loop end' })).toBeVisible();
    const loopToggle = toolbar.getByRole('button', { name: /^loop$/i });
    await expect(loopToggle).toHaveAttribute('aria-pressed', 'true');

    // Step speed down by 5% via toolbar button.
    await toolbar.getByRole('button', { name: 'Slower by 5 percent' }).click();
    await expect(toolbar.getByRole('spinbutton', { name: 'Speed' })).toHaveText('95%');

    // Open Labels popover and switch to Note names -> Computer keys, then close Popover before checkA11y.
    await toolbar.getByRole('button', { name: 'Labels' }).click();
    const labelsDialog = page.getByRole('dialog', { name: 'Labels' });
    await labelsDialog.getByText('Note names', { exact: true }).click();
    await expect(page.getByRole('group', { name: 'Piano keyboard' }).getByText('C4')).toBeVisible();

    await labelsDialog.getByText('Computer keys', { exact: true }).click();
    await expect(page.getByRole('group', { name: 'Piano keyboard' }).getByText('A', { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(labelsDialog).toBeHidden();

    await checkA11y(page);
  });

  test('F02-E1 speed clamps at 25% and 150%; loop end respects minimum span', async ({ page, supabase: _sb }) => {
    await page.goto('/#/play/ks-ode?mode=rhythm&hand=both&speed=30');
    await page.waitForSelector('canvas', { state: 'attached' });
    const toolbar = page.getByRole('toolbar', { name: 'Playback controls' });
    await expect(toolbar).toBeVisible();
    await page.keyboard.press('Space');
    await expect(toolbar.getByRole('button', { name: 'Play' })).toBeVisible();
    const slower = toolbar.getByRole('button', { name: 'Slower by 5 percent' });
    const faster = toolbar.getByRole('button', { name: 'Faster by 5 percent' });
    const spin = toolbar.getByRole('spinbutton', { name: 'Speed' });

    await slower.click();
    await expect(spin).toHaveText('25%');
    await expect(slower).toHaveAttribute('aria-disabled', 'true');
    await slower.click({ force: true });
    await expect(spin).toHaveText('25%');

    // Jump to max via End key on spinbutton.
    await spin.focus();
    await page.keyboard.press('End');
    await expect(spin).toHaveText('150%');
    await expect(faster).toHaveAttribute('aria-disabled', 'true');

    // Set loop at start -> advance one bar -> set loop end -> nudge loop start right; span stays >= 250 ms.
    await toolbar.getByRole('button', { name: /loop start/i }).click();
    const pos = page.getByRole('slider', { name: 'Song position' });
    await pos.focus();
    await page.keyboard.press('ArrowRight');
    await toolbar.getByRole('button', { name: /loop end/i }).click();

    const startHandle = page.getByRole('slider', { name: 'Loop start' });
    const endHandle = page.getByRole('slider', { name: 'Loop end' });
    await startHandle.focus();
    await page.keyboard.press('ArrowRight');
    const startVal = Number(await startHandle.getAttribute('aria-valuenow'));
    const endVal = Number(await endHandle.getAttribute('aria-valuenow'));
    expect(endVal - startVal).toBeGreaterThanOrEqual(250);
  });

  test('F02-E2 metronome, help overlay (F1), and pause menu (Esc -> Resume / Restart / Quit)', async ({ page, supabase: _sb }) => {
    await page.goto('/#/play/ks-ode?mode=rhythm&hand=both&speed=100');
    await page.waitForSelector('canvas', { state: 'attached' });
    const toolbar = page.getByRole('toolbar', { name: 'Playback controls' });
    await expect(toolbar).toBeVisible();
    await page.keyboard.press('Space');
    await expect(toolbar.getByRole('button', { name: 'Play' })).toBeVisible();
    const met = toolbar.getByRole('button', { name: 'Metronome' });
    await expect(met).toHaveAttribute('aria-pressed', 'false');
    await met.click();
    await expect(met).toHaveAttribute('aria-pressed', 'true');

    // Open help via toolbar or F1, scan a11y, close with Close button.
    await page.keyboard.press('F1');
    const helpDialog = page.getByRole('dialog', { name: 'Help' });
    await expect(helpDialog).toBeVisible();
    await checkA11y(page);
    await helpDialog.getByRole('button', { name: 'Close' }).click();
    await expect(helpDialog).toBeHidden();

    // Open Pause menu via Escape -> Restart -> Pause menu again -> Quit to songs.
    await page.keyboard.press('Escape');
    const pauseDialog = page.getByRole('dialog', { name: 'Paused' });
    await expect(pauseDialog).toBeVisible();
    await checkA11y(page);

    // Restart replaces the session: wait for the new one (the old Stage's toolbar is briefly still on screen).
    const stage = page.locator('main[data-session-id]');
    const before = await stage.getAttribute('data-session-id');
    await pauseDialog.getByRole('button', { name: /restart/i }).click();
    await expect(pauseDialog).toBeHidden();
    await expect(stage).not.toHaveAttribute('data-session-id', before ?? '');
    await expect(page.getByRole('toolbar', { name: 'Playback controls' })).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(pauseDialog).toBeVisible();
    await pauseDialog.getByRole('button', { name: 'Quit to songs' }).click();
    await expect(page).toHaveURL(/#\/songs\?song=ks-ode/);
  });
});
