import { test, expect, checkA11y } from './helpers/fixtures';
import { makeOrchestralMidi } from './helpers/midi';

test.describe('F04 Direct song route, multi-part orchestral MIDI, and missing/404 routes', () => {
  test('F04-E1 16-part non-piano + drum MIDI assigns busiest pitched part and opens S04 & S05', async ({ page, supabase: _sb }) => {
    await page.goto('/#/settings/songs');
    await page.getByLabel('Choose MIDI files to import').setInputFiles({
      name: 'symphony-16.mid',
      mimeType: 'audio/midi',
      buffer: makeOrchestralMidi('Symphony Test'),
    });
    await expect(page.getByRole('status').filter({ hasText: '1 song added' })).toBeVisible();

    await page.goto('/#/songs');
    await page.getByRole('row', { name: /symphony test/i }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page).toHaveURL(/#\/song\/u.*\/setup/);
    await expect(page.getByRole('heading', { name: 'Symphony Test' })).toBeVisible();
    await checkA11y(page);

    await page.getByRole('link', { name: /hands, colours and instruments/i }).click();
    await expect(page).toHaveURL(/#\/song\/u.*\/parts/);
    await expect(page.getByText('16 parts.')).toBeVisible();
    await expect(page.getByRole('region', { name: /part 10: percussion/i })).toBeVisible();
    await checkA11y(page);
  });

  test('F04-N1 deleted/nonexistent song ID and unknown route 404 screen', async ({ page, supabase: _sb }) => {
    await page.goto('/#/song/does-not-exist/setup');
    await expect(page.getByText('That song is not in your library')).toBeVisible();
    await checkA11y(page);
    await page.getByRole('button', { name: 'Back to songs' }).click();
    await expect(page).toHaveURL(/#\/songs/);

    await page.goto('/#/unknown-route-xyz');
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
    await checkA11y(page);
  });
});
