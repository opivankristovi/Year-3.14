import { test, expect, checkA11y } from './helpers/fixtures';

const SAMPLE_MUSICXML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <work><work-title>Aurora Prelude</work-title></work>
  <part-list>
    <score-part id="P1"><part-name>Piano</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
      </attributes>
      <sound tempo="120"/>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><staff>1</staff></note>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><staff>1</staff></note>
      <backup><duration>2</duration></backup>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>2</duration><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`;

test.describe('F18 Free Play, 6-track Recorder, MusicXML, Sheet Music, Song Store, and UI Languages', () => {
  test('F18-H1 Free Play (S12) detects live chords and navigates to Recorder (S13)', async ({ page, supabase: _sb }) => {
    await page.goto('/#/free-play');
    await expect(page.getByRole('heading', { name: /free play \(s12\)/i })).toBeVisible();
    await checkA11y(page);

    // Hold C4 + E4 + G4 via computer keys (A, D, G).
    await page.keyboard.down('a');
    await page.keyboard.down('d');
    await page.keyboard.down('g');
    await expect(page.getByTestId('freeplay-chord')).toContainText('C major');
    await page.keyboard.up('a');
    await page.keyboard.up('d');
    await page.keyboard.up('g');

    await page.getByRole('button', { name: /open recorder/i }).click();
    await expect(page).toHaveURL(/#\/free-play\/record$/);
  });

  test('F18-H2 Recorder (S13) records multi-track, restores unsaved draft on reload, and saves to library', async ({ page, supabase: _sb }) => {
    await page.goto('/#/free-play/record');
    await expect(page.getByRole('heading', { name: /recorder \(s13\)/i })).toBeVisible();
    await checkA11y(page);

    // Record a note on Track 1.
    await page.getByRole('button', { name: 'Record', exact: true }).click();
    await page.keyboard.down('a');
    await page.waitForTimeout(140);
    await page.keyboard.up('a');
    await page.getByRole('button', { name: 'Stop recording' }).click();

    // Reload: unsaved draft is restored automatically.
    await page.reload();
    await expect(page.getByText(/restored unsaved recording/i)).toBeVisible();

    // Arm Track 2 and record another note over Track 1.
    await page.getByRole('button', { name: 'Arm Track 2' }).click();
    await page.getByRole('button', { name: 'Record', exact: true }).click();
    await page.keyboard.down('d');
    await page.waitForTimeout(140);
    await page.keyboard.up('d');
    await page.getByRole('button', { name: 'Stop recording' }).click();

    // Save as song into library.
    await page.getByRole('button', { name: 'Save song', exact: true }).click();
    const dlg = page.getByRole('dialog', { name: 'Save recording as song' });
    await dlg.getByLabel('Song title').fill('My Six Track Song');
    await dlg.getByRole('button', { name: 'Save song' }).click();
    await expect(page.getByText('Recording saved to your song library.')).toBeVisible();

    await page.goto('/#/songs');
    await expect(page.getByRole('row', { name: /my six track song/i })).toBeVisible();
  });

  test('F18-H3 MusicXML import (S15) and Sheet music view (S08 / S07)', async ({ page, supabase: _sb }) => {
    await page.goto('/#/settings/songs');
    await page.getByLabel('Choose MIDI files to import').setInputFiles({
      name: 'aurora.musicxml',
      mimeType: 'application/xml',
      buffer: Buffer.from(SAMPLE_MUSICXML, 'utf8'),
    });
    await expect(page.getByRole('status').filter({ hasText: '1 song added' })).toBeVisible();

    await page.goto('/#/songs');
    await page.getByRole('row', { name: /aurora prelude/i }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: /^play$/i }).click();
    await page.waitForSelector('canvas', { state: 'attached' });

    // F2 opens sheet music strip, F3 cycles size, F5 turns off falling notes into full-screen sheet music.
    await page.keyboard.press('F2');
    await expect(page.locator('[data-sheet-mode="strip"]')).toBeVisible();
    await page.keyboard.press('F3');
    await expect(page.locator('[data-sheet-mode="strip"]')).toHaveAttribute('data-sheet-size', '3');
    await page.keyboard.press('F5');
    await expect(page.locator('[data-sheet-mode="fullscreen"]')).toBeVisible();
  });

  test('F18-H4 Song store (S19) installs pack songs and UI language (S17) persists', async ({ page, supabase: _sb }) => {
    await page.goto('/#/store');
    await checkA11y(page);
    const preludeCard = page.getByRole('listitem', { name: 'Prelude in C Major (BWV 846)' });
    await preludeCard.getByRole('button', { name: 'Add Prelude in C Major (BWV 846)' }).click();
    await expect(preludeCard.getByText('In your library')).toBeVisible();

    await page.goto('/#/songs');
    await expect(page.getByRole('row', { name: /prelude in c major/i })).toBeVisible();

    await page.goto('/#/settings/general');
    await page.getByRole('button', { name: /language/i }).click();
    await page.getByRole('option', { name: /español/i }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  });

  test('F18-H5 Landing page (/landing) renders all launch sections cleanly and passes axe', async ({ page, supabase: _sb }) => {
    await page.goto('/#/landing');
    await expect(page.getByRole('heading', { level: 1, name: /every note on the clock/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /built to fix what frustrates/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /how it works/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /every detail rebuilt/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /^free songs$/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /frequently asked questions/i })).toBeVisible();
    await checkA11y(page);

    const download = page.getByRole('link', { name: /download for windows/i }).first();
    await expect(download).toHaveAttribute('href', 'https://github.com/opivankristovi/Year-3.14/releases/latest');
    await page.getByRole('button', { name: /play in your browser/i }).first().click();
    await expect(page).toHaveURL(/#\/songs/);
  });
});
