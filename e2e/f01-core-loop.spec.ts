import { test, expect, checkA11y } from './helpers/fixtures';
import { makeShortSongMidi } from './helpers/midi';

test.describe('F01 Core practice loop', () => {
  test('F01-H1 happy path: S01 -> S02 -> S03 -> S04 -> S07 -> S11 -> S02', async ({ page, supabase: _sb }) => {
    test.setTimeout(90_000);
    await page.goto('/');
    await checkA11y(page);

    await page.getByRole('button', { name: /play a song/i }).click();
    await expect(page).toHaveURL(/#\/songs/);
    await checkA11y(page);

    const odeRow = page.getByRole('row', { name: /ode to joy/i });
    await odeRow.click();
    await expect(page.getByRole('region', { name: 'Ode to Joy' })).toBeVisible();
    await checkA11y(page);

    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page).toHaveURL(/#\/song\/ks-ode\/setup/);
    await checkA11y(page);

    await page.getByRole('radiogroup', { name: 'Play mode' }).getByText('Practice', { exact: true }).click();
    await page.getByRole('radiogroup', { name: 'Which hand' }).getByText('Right').click();

    // Navigate to S07 with dev autoplay=1 to complete all 48 right-hand notes cleanly end-to-end.
    await page.getByRole('button', { name: /^play$/i }).click();
    await expect(page).toHaveURL(/#\/play\/ks-ode\?/);
    await page.waitForSelector('canvas', { state: 'attached' });
    await checkA11y(page);

    // Run the full song with &autoplay=1 at 150% (Practice is never ranked; Ode is ~38 s at 100%, longer than a sane timeout).
    await page.goto('/#/play/ks-ode?mode=melody&hand=right&speed=150&autoplay=1');
    await expect(page).toHaveURL(/#\/results\//, { timeout: 45_000 });
    await expect(page.getByRole('region', { name: 'Results' })).toBeVisible();
    await expect(page.getByText('/ 100')).toBeVisible();
    await expect(page.getByText('Practice runs are not ranked')).toBeVisible();
    await checkA11y(page);

    await page.getByRole('button', { name: /back to songs/i }).click();
    await expect(page).toHaveURL(/#\/songs\?song=ks-ode/);
    await expect(page.getByRole('region', { name: 'Ode to Joy' }).getByText(/\d+ \/ 100/)).toBeVisible();
  });

  test('F01-E1 & F01-E2 computer keys, mouse key press, wrong note, and partial chord in Practice', async ({ page, supabase: _sb }) => {
    const midi = makeShortSongMidi({
      name: 'Chord Drill',
      bpm: 300,
      notes: [
        { midi: 60, timeBeats: 0, durationBeats: 0.8 },
        { midi: 64, timeBeats: 0, durationBeats: 0.8 }, // chord C4 + E4
        { midi: 65, timeBeats: 1, durationBeats: 0.8 }, // F4
      ],
    });

    await page.goto('/#/settings/songs');
    await page.getByLabel('Choose MIDI files to import').setInputFiles({
      name: 'chord-drill.mid',
      mimeType: 'audio/midi',
      buffer: midi,
    });
    await expect(page.getByRole('status').filter({ hasText: '1 song added' })).toBeVisible();

    await page.goto('/#/songs');
    await page.getByRole('row', { name: /chord drill/i }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page).toHaveURL(/#\/song\/.*\/setup/);

    await page.getByRole('radiogroup', { name: 'Play mode' }).getByText('Practice', { exact: true }).click();
    await page.getByRole('button', { name: /^play$/i }).click();
    await expect(page).toHaveURL(/#\/play\//);

    // Wait until Practice pauses at the first chord.
    await expect(page.getByText(/waiting for c4 \+ e4/i)).toBeVisible({ timeout: 10_000 });

    // Wrong note (W = C#4) must not satisfy the chord.
    await page.keyboard.press('w');
    await expect(page.getByText(/waiting for c4 \+ e4/i)).toBeVisible();

    // Partial chord: A (C4) leaves E4 waiting.
    await page.keyboard.press('a');
    await expect(page.getByText(/waiting for e4/i)).toBeVisible();

    // Finish chord with D (E4), then hit F4 via mouse click on the on-screen keyboard.
    await page.keyboard.press('d');
    await expect(page.getByText(/waiting for f4/i)).toBeVisible();
    await page.getByRole('group', { name: 'Piano keyboard' }).getByText('F', { exact: true }).click();

    await expect(page).toHaveURL(/#\/results\//, { timeout: 15_000 });
    await expect(page.getByText('100.0%')).toBeVisible();
  });

  test('F01-E3 song with all parts set to Background disables hands on S04 leaving Watch', async ({ page, supabase: _sb }) => {
    await page.goto('/#/song/ks-twinkle/parts');
    await expect(page.getByRole('heading', { name: /twinkle twinkle/i })).toBeVisible();
    for (const part of ['Right hand', 'Left hand']) {
      await page.getByRole('region', { name: new RegExp(part, 'i') }).getByRole('radiogroup', { name: 'Hand' }).getByText('Background', { exact: true }).click();
    }
    await page.getByRole('button', { name: /^save$/i }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Parts saved' })).toBeVisible();

    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page).toHaveURL(/#\/song\/ks-twinkle\/setup/);
    await expect(page.getByRole('radio', { name: /^left/i })).toBeDisabled();
    await expect(page.getByRole('radio', { name: /^right/i })).toBeDisabled();
    await expect(page.getByRole('radio', { name: /^both/i })).toBeDisabled();
    await expect(page.getByRole('radio', { name: /^watch/i })).toBeEnabled();
  });

  test('F01-E4 reload and Back mid-flow preserve route cleanly', async ({ page, supabase: _sb }) => {
    await page.goto('/#/song/ks-ode/setup');
    await expect(page.getByRole('heading', { name: 'Ode to Joy' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Ode to Joy' })).toBeVisible();
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page).toHaveURL(/#\/songs/);
  });

  test('F01-E5 mobile width (390x844) layout & keyboard-only menu navigation', async ({ page, supabase: _sb }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await checkA11y(page);

    // Keyboard-only navigation on main menu using ArrowDown + Enter.
    const menu = page.getByRole('group', { name: 'Main menu' });
    await expect(menu.getByRole('button', { name: /play a song/i })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#\/songs/);

    // No horizontal page overflow at mobile width.
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(overflow).toBe(false);

    // Select a song: detail sheet opens as overlay and closes cleanly.
    await page.getByRole('row', { name: /ode to joy/i }).click();
    await expect(page.getByRole('button', { name: 'Close details' })).toBeVisible();
    await checkA11y(page);
    await page.getByRole('button', { name: 'Close details' }).click();
    await expect(page.getByRole('button', { name: 'Close details' })).toBeHidden();
  });

});
