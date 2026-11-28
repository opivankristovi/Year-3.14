import { test, expect, checkA11y } from './helpers/fixtures';
import { makeShortSongMidi, makeWideSingleTrackMidi } from './helpers/midi';

async function importWide(page: import('@playwright/test').Page, name: string, includeDrums = false) {
  await page.goto('/#/settings/songs');
  await page.getByLabel('Choose MIDI files to import').setInputFiles({
    name: 'wide-solo.mid',
    mimeType: 'audio/midi',
    buffer: makeWideSingleTrackMidi({ name, includeDrums }),
  });
  await expect(page.getByRole('status').filter({ hasText: '1 song added' })).toBeVisible();
  await page.goto('/#/songs');
  await page.getByRole('row', { name: new RegExp(name, 'i') }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
}

test.describe('F05 Hand splitter (S06)', () => {
  test('F05-E1 split a one-track piano file: auto split, save, both hands on S04', async ({ page, supabase: _sb }) => {
    await importWide(page, 'Split Me');
    await page.getByRole('link', { name: /hands, colours and instruments/i }).click();
    await page.getByRole('link', { name: /split this part/i }).click();
    await expect(page).toHaveURL(/#\/song\/.*\/parts\/0\/split/);
    await expect(page.getByRole('heading', { name: 'Hand splitter' })).toBeVisible();
    const roll = page.getByRole('application', { name: 'Notes of this part' });
    await expect(roll).toBeVisible();
    await expect(page.getByText('Left 2', { exact: true })).toBeVisible(); // 36, 48 below middle C
    await checkA11y(page);

    // Keyboard: first note takes the focus, R sends it right, undo brings it back.
    await roll.focus();
    await expect(page.getByTestId('roll-focus')).toContainText('Note 1 of 5');
    await page.keyboard.press('r');
    await expect(page.getByText('Left 1', { exact: true })).toBeVisible();
    await expect(page.getByText('Unsaved changes')).toBeVisible();
    await page.keyboard.press('Control+z');
    await expect(page.getByText('Left 2', { exact: true })).toBeVisible();

    // Auto split, then save.
    await page.getByRole('button', { name: 'Auto split' }).click();
    await expect(page.getByText('Left 2', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: /^save$/i }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Split saved' })).toBeVisible();
    await expect(page.getByText('Unsaved changes')).toBeHidden();

    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page).toHaveURL(/#\/song\/.*\/parts$/);
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page).toHaveURL(/#\/song\/.*\/setup/);
    await expect(page.getByRole('radio', { name: /^left/i })).toBeEnabled();
    await expect(page.getByRole('radio', { name: /^right/i })).toBeEnabled();
  });

  test('F05-E1 a saved split is what the chart uses, and Split from here moves the line', async ({ page, supabase: _sb }) => {
    await importWide(page, 'Line Me');
    await page.getByRole('link', { name: /hands, colours and instruments/i }).click();
    await page.getByRole('link', { name: /split this part/i }).click();
    await expect(page.getByText('Left 2', { exact: true })).toBeVisible();

    // Raise the line above C6 for the whole song: every note goes left.
    for (let i = 0; i < 26; i++) await page.getByRole('button', { name: 'Raise the split line' }).click();
    await page.getByRole('button', { name: 'Split from here' }).click();
    await expect(page.getByText('Left 5', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText('Left 2', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Redo' }).click();
    await expect(page.getByText('Left 5', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: /^save$/i }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Split saved' })).toBeVisible();

    await page.reload();
    await expect(page.getByText('Left 5', { exact: true })).toBeVisible();
  });

  test('F05-E2 unsaved split asks before leaving', async ({ page, supabase: _sb }) => {
    await importWide(page, 'Guard Me');
    await page.getByRole('link', { name: /hands, colours and instruments/i }).click();
    await page.getByRole('link', { name: /split this part/i }).click();
    await page.getByRole('button', { name: 'Auto split' }).click();
    await page.getByRole('button', { name: 'Back' }).click();
    const dlg = page.getByRole('dialog', { name: 'Keep your split?' });
    await expect(dlg).toBeVisible();
    await dlg.getByRole('button', { name: 'Keep editing' }).click();
    await expect(dlg).toBeHidden();
    await page.getByRole('button', { name: 'Back' }).click();
    await dlg.getByRole('button', { name: 'Discard changes' }).click();
    await expect(page).toHaveURL(/#\/song\/.*\/parts$/);
  });

  test('F05-E4 drums cannot be split, a missing part is reported, a fixed-hand part can be made custom', async ({ page, supabase: _sb }) => {
    await importWide(page, 'Odd Parts', true);
    await page.getByRole('link', { name: /hands, colours and instruments/i }).click();
    const url = page.url().replace(/\/parts$/, '');
    await page.goto(`${url}/parts/1/split`);
    await expect(page.getByText('Drums play as background')).toBeVisible();
    await page.goto(`${url}/parts/9/split`);
    await expect(page.getByText('Part not found')).toBeVisible();

    await page.goto(`${url}/parts`);
    await page
      .getByRole('region', { name: /part 1: solo piano/i })
      .getByRole('radiogroup', { name: 'Hand' })
      .getByText('Right', { exact: true })
      .click();
    await page.getByRole('button', { name: /^save$/i }).click();
    await page.goto(`${url}/parts/0/split`);
    await expect(page.getByText('This part is not set to Custom')).toBeVisible();
    await page.getByRole('button', { name: 'Make this part custom' }).click();
    await expect(page.getByRole('application', { name: 'Notes of this part' })).toBeVisible();
    await expect(page.getByText('Unsaved changes')).toBeVisible();
  });

  test('F05-E5 click a note to switch its hand and drag the split line', async ({ page, supabase: _sb }) => {
    await page.goto('/#/settings/songs');
    await page.getByLabel('Choose MIDI files to import').setInputFiles({ name: 'w.mid', mimeType: 'audio/midi', buffer: makeWideSingleTrackMidi({ name: 'Pointer Wide' }) });
    await expect(page.getByRole('status').filter({ hasText: '1 song added' })).toBeVisible();
    await page.goto('/#/songs');
    await page.getByRole('row', { name: /pointer wide/i }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('link', { name: /hands, colours and instruments/i }).click();
    await page.getByRole('link', { name: /split this part/i }).click();
    const roll = page.getByRole('application', { name: 'Notes of this part' });
    await expect(roll).toBeVisible();
    const box = (await roll.boundingBox())!;
    // click the 60 note (index 2): x about 52 + 0.7s
    const plotW = box.width - 52;
    const msPerPx = (await page.getByText(/s in view/).innerText()).match(/[\d.]+/)![0];
    const vis = parseFloat(msPerPx) * 1000;
    const x = box.x + 52 + (700 + 100) / (vis / plotW);
    const rowH = (box.height - 20) / 53;
    const y = box.y + 20 + (86 - 60) * rowH + rowH / 2;
    await page.mouse.click(x, y);
    await expect(page.getByText('Left 3', { exact: true })).toBeVisible(); // note 60 flipped to left
    await expect(page.getByTestId('roll-focus')).toContainText('Note 3 of 5');
    // drag the line: from y of line 60 up
    const lineY = box.y + 20 + (86 - 60 + 1) * rowH;
    const dx = box.x + 52 + plotW * 0.9;
    await page.mouse.move(dx, lineY);
    await page.mouse.down();
    await page.mouse.move(dx, lineY - 30, { steps: 5 });
    await page.mouse.up();
    await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Redo' })).toBeDisabled();
    await page.getByRole('button', { name: 'Undo' }).click(); // the drag was one step
    await expect(page.getByText('Left 3', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText('Left 2', { exact: true })).toBeVisible();
  });

  test('F05-E6 a very long part (5,000 notes) loads, auto splits and scrolls', async ({ page, supabase: _sb }) => {
    const notes = Array.from({ length: 5000 }, (_, i) => ({ midi: 36 + ((i * 7) % 50), timeBeats: i * 0.25, durationBeats: 0.2 }));
    await page.goto('/#/settings/songs');
    await page.getByLabel('Choose MIDI files to import').setInputFiles({ name: 'big.mid', mimeType: 'audio/midi', buffer: makeShortSongMidi({ name: 'Long Piece', bpm: 120, notes }) });
    await expect(page.getByRole('status').filter({ hasText: '1 song added' })).toBeVisible();
    await page.goto('/#/songs');
    await page.getByRole('row', { name: /long piece/i }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('link', { name: /hands, colours and instruments/i }).click();
    await page.getByRole('region', { name: /part 1/i }).getByRole('radiogroup', { name: 'Hand' }).getByText('Custom', { exact: true }).click();
    await page.getByRole('link', { name: /split this part/i }).click();
    const roll = page.getByRole('application', { name: 'Notes of this part' });
    await expect(roll).toBeVisible();
    await page.getByRole('button', { name: 'Auto split' }).click();
    await expect(page.getByText(/^Left \d/)).toBeVisible();
    await roll.focus();
    await page.keyboard.press('End');
    await page.keyboard.press('PageDown');
    await expect(page.getByTestId('roll-focus')).toContainText('Note 5000 of 5000');
    await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.press('l');
    await expect(page.getByTestId('roll-focus')).toContainText('3 selected');
    await expect(page.getByTestId('roll-focus')).toContainText('left hand');
  });
});
