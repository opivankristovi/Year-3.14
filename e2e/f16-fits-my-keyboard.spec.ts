import { test, expect, checkA11y } from './helpers/fixtures';
import { makeEmptyNotesMidi, makeShortSongMidi } from './helpers/midi';

// Fix-plan #1 (Fits my keyboard, Fold into my range) and #4 (zoom presets).

const note = (midi: number, timeBeats: number) => ({ midi, timeBeats, durationBeats: 0.8 });

/** C4 to F4: fits any keyboard. */
const narrowTune = () => makeShortSongMidi({ name: 'Narrow Tune', notes: [note(60, 0), note(62, 1), note(64, 2), note(65, 3)] });
/** C1 to C7, and a chord at the end whose two notes land on one key after folding into 49 keys (C1 and C2 both become C2). */
const widePiece = () =>
  makeShortSongMidi({ name: 'Wide Piece', notes: [note(24, 0), note(60, 1), note(96, 2), note(24, 3), note(36, 3)] });

async function importSongs(page: import('@playwright/test').Page, files: { name: string; buffer: Buffer }[]) {
  await page.goto('/#/settings/songs');
  await page.getByLabel('Choose MIDI files to import').setInputFiles(files.map((f) => ({ ...f, mimeType: 'audio/midi' })));
  await expect(page.getByRole('status').filter({ hasText: /songs? added/ })).toBeVisible();
}

async function use49Keys(page: import('@playwright/test').Page) {
  await page.goto('/#/settings/devices');
  await page.getByRole('button', { name: '49 keys' }).click();
  await expect(page.getByRole('button', { name: '49 keys' })).toHaveAttribute('aria-pressed', 'true');
}

type KsWindow = { __ks?: { session: { info: { notes: { pitch: number }[]; playable: number; folded?: boolean; chartHash: string } } } };

test.describe('F16 Fits my keyboard, fold into my range, zoom presets', () => {
  test('F16-H1 49-key profile: badges, the filter, and Fold into my range on the setup screen', async ({ page, supabase: _sb }) => {
    await importSongs(page, [
      { name: 'narrow.mid', buffer: narrowTune() },
      { name: 'wide.mid', buffer: widePiece() },
    ]);
    await use49Keys(page);

    await page.goto('/#/songs');
    const narrow = page.getByRole('row', { name: /narrow tune/i });
    const wide = page.getByRole('row', { name: /wide piece/i });
    // The badge says it in words, not just in colour.
    await expect(narrow.getByTestId('fit-badge')).toHaveText('Fits');
    await expect(wide.getByTestId('fit-badge')).toHaveText('Needs 24 keys more');
    await checkA11y(page);

    // The filter keeps only songs that fit, and says what it is doing.
    await page.getByText('Fits my keyboard', { exact: true }).click();
    await expect(page.getByText(/Only songs that stay inside your 49 keys/)).toBeVisible();
    await expect(page.getByRole('row', { name: /narrow tune/i })).toBeVisible();
    await expect(page.getByRole('row', { name: /wide piece/i })).toHaveCount(0);
    for (const badge of await page.getByTestId('fit-badge').all()) await expect(badge).toHaveText('Fits');
    await page.reload();
    await expect(page.getByRole('switch', { name: 'Fits my keyboard' })).toBeChecked(); // remembered
    await page.getByText('Fits my keyboard', { exact: true }).click();

    // S03: the detail panel shows the song against the keyboard.
    await wide.click();
    const panel = page.getByRole('region', { name: 'Range and your keyboard' });
    await expect(panel).toContainText('C1 to C7');
    await expect(panel).toContainText('Needs 24 more keys than you have');

    // S04: the same, plus the fold option and the board note.
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page).toHaveURL(/#\/song\/u.*\/setup/);
    await expect(page.getByRole('heading', { name: 'Your keyboard' })).toBeVisible();
    await expect(page.getByTestId('fit-summary')).toContainText('C2 to C6, 49 keys');
    await expect(page.getByText('Folded charts are ranked separately.')).toBeVisible();
    await checkA11y(page);
    const fold = page.getByRole('switch', { name: 'Fold into my range' });
    await expect(fold).not.toBeChecked();
    await page.getByText('Fold into my range', { exact: true }).click();
    await expect(fold).toBeChecked();
    const setupUrl = page.url();

    // Play: the chart is folded; the two notes of the final chord became one.
    await page.getByRole('button', { name: 'Play' }).click();
    await expect(page).toHaveURL(/fold=1/);
    await page.waitForSelector('canvas', { state: 'attached' });
    const folded = await page.evaluate(() => {
      const info = (window as unknown as KsWindow).__ks!.session.info;
      return { pitches: info.notes.map((n) => n.pitch), playable: info.playable, folded: info.folded, hash: info.chartHash };
    });
    expect(folded.folded).toBe(true);
    expect(folded.pitches.every((p) => p >= 36 && p <= 84)).toBe(true);
    expect(folded.pitches).toHaveLength(4);

    // The same song unfolded has another chart hash (so another board) and its original pitches.
    const playUrl = page.url();
    await page.goto('about:blank');
    await page.goto(playUrl.replace(/&fold=1/, ''));
    await page.waitForSelector('canvas', { state: 'attached' });
    const plain = await page.evaluate(() => {
      const info = (window as unknown as KsWindow).__ks!.session.info;
      return { pitches: info.notes.map((n) => n.pitch), folded: info.folded, hash: info.chartHash };
    });
    expect(plain.folded).toBe(false);
    expect(Math.min(...plain.pitches)).toBe(24);
    expect(plain.hash).not.toBe(folded.hash);

    // Back on setup the fold choice is remembered for this song.
    await page.goto(setupUrl);
    await expect(page.getByRole('switch', { name: 'Fold into my range' })).toBeChecked();
  });

  test('F16-E1 no device profile, an 88-key profile, and an unreadable song', async ({ page, supabase: _sb }) => {
    await importSongs(page, [{ name: 'wide.mid', buffer: widePiece() }]);
    // A file with no notes is added as an unreadable row (no "added" toast to wait for).
    await page.getByLabel('Choose MIDI files to import').setInputFiles({ name: 'empty.mid', mimeType: 'audio/midi', buffer: makeEmptyNotesMidi() });
    await page.waitForTimeout(800);

    // Default: no keyboard told. No filter, no badges; S04 says how to set one up and does not offer folding.
    await page.goto('/#/songs');
    await expect(page.getByRole('row', { name: /wide piece/i })).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Fits my keyboard' })).toHaveCount(0);
    await expect(page.getByTestId('fit-badge')).toHaveCount(0);
    await page.getByRole('row', { name: /wide piece/i }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByTestId('fit-summary')).toContainText('88 keys (not set)');
    await expect(page.getByTestId('fit-summary')).toContainText('This fits a full piano.');
    await expect(page.getByRole('link', { name: 'Set my keyboard' })).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Fold into my range' })).toHaveCount(0);
    await checkA11y(page);

    // An explicit 88-key profile behaves the same: nothing to filter.
    await page.goto('/#/settings/devices');
    await page.getByRole('button', { name: '88 keys' }).click();
    await page.goto('/#/songs');
    await expect(page.getByRole('switch', { name: 'Fits my keyboard' })).toHaveCount(0);

    // A song with no notes is shown as unreadable and never gets a fit badge, on a small keyboard either.
    await use49Keys(page);
    await page.goto('/#/songs');
    await expect(page.getByRole('row', { name: /wide piece/i }).getByTestId('fit-badge')).toBeVisible();
    await expect(page.getByRole('row', { name: /empty/i }).getByTestId('fit-badge')).toHaveCount(0);
  });

  test('F16-E2 a song wider than any keyboard can still be folded onto 88 keys', async ({ page, supabase: _sb }) => {
    // C0 (12) to E8 (112): past both ends of an 88-key piano.
    await importSongs(page, [
      { name: 'huge.mid', buffer: makeShortSongMidi({ name: 'Huge Piece', notes: [note(12, 0), note(60, 1), note(112, 2), note(64, 3)] }) },
    ]);
    await page.goto('/#/songs');
    await page.getByRole('row', { name: /huge piece/i }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByTestId('fit-summary')).toContainText('Wider than a full piano');
    const fold = page.getByRole('switch', { name: 'Fold into my range' });
    await page.getByText('Fold into my range', { exact: true }).click();
    await page.getByRole('button', { name: 'Play' }).click();
    await page.waitForSelector('canvas', { state: 'attached' });
    const pitches = await page.evaluate(() => (window as unknown as KsWindow).__ks!.session.info.notes.map((n) => n.pitch));
    expect(pitches.every((p) => p >= 21 && p <= 108)).toBe(true);
  });

  test('F16-Z1 zoom presets on the play screen: song notes, my keyboard, full 88; remembered', async ({ page, supabase: _sb }) => {
    await use49Keys(page);
    await page.goto('/#/play/ks-ode?mode=melody&hand=both&speed=100');
    await page.waitForSelector('canvas', { state: 'attached' });
    const keyboard = page.getByRole('group', { name: 'Piano keyboard' });
    const keys = () => keyboard.locator('[data-midi]');

    const open = async () => {
      await page.mouse.move(400, 400);
      await page.getByRole('button', { name: 'Zoom' }).click();
    };
    const pick = async (name: string) => {
      await open();
      await page.getByRole('dialog', { name: 'Zoom' }).getByText(name, { exact: true }).click();
      await page.keyboard.press('Escape');
    };

    // Default is the song's notes: fewer keys than the 49 on the keyboard.
    const songKeys = await keys().count();
    expect(songKeys).toBeLessThan(49);
    await expect(page.getByRole('button', { name: 'Zoom' })).toContainText('Song notes');

    await pick('My keyboard');
    await expect(keys()).toHaveCount(49);
    await expect(keyboard.locator('[data-midi="36"]')).toHaveCount(1);
    await expect(keyboard.locator('[data-midi="35"]')).toHaveCount(0);
    await expect(keyboard.locator('[data-midi="84"]')).toHaveCount(1);

    await pick('Full 88');
    await expect(keys()).toHaveCount(88);
    await expect(keyboard.locator('[data-midi="21"]')).toHaveCount(1);
    await expect(keyboard.locator('[data-midi="108"]')).toHaveCount(1);

    // Remembered across a reload.
    await page.reload();
    await page.waitForSelector('canvas', { state: 'attached' });
    await expect(keys()).toHaveCount(88);
    await page.mouse.move(400, 400);
    await expect(page.getByRole('button', { name: 'Zoom' })).toContainText('Full 88');
  });

  test('F16-Z2 My keyboard is off until a keyboard size is set, and the song view is tighter on a small screen', async ({ page, supabase: _sb }) => {
    await page.setViewportSize({ width: 390, height: 780 });
    await importSongs(page, [{ name: 'narrow.mid', buffer: narrowTune() }]);
    await page.goto('/#/songs');
    await page.getByRole('row', { name: /narrow tune/i }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: 'Play' }).click();
    await page.waitForSelector('canvas', { state: 'attached' });

    const keyboard = page.getByRole('group', { name: 'Piano keyboard' });
    const small = await keyboard.locator('[data-midi]').count();
    expect(small).toBeLessThanOrEqual(24); // two octaves on a wide screen would be 25+ keys
    await page.mouse.move(200, 300);
    await page.getByRole('button', { name: 'Zoom' }).click();
    await expect(page.getByRole('radio', { name: 'My keyboard' })).toBeDisabled();
    await expect(page.getByText('Pick your keyboard in Devices first.')).toBeVisible();
  });
});
