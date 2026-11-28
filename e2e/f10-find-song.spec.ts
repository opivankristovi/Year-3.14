import { test, expect, checkA11y } from './helpers/fixtures';

test.describe('F10 Find a song fast (S02 & S03)', () => {
  test('F10-H1 group tiles, breadcrumb, search, composer/tag prefixes, and sort bar', async ({ page, supabase: _sb }) => {
    await page.goto('/#/songs');
    await checkA11y(page);

    // Filter by group tile, then return via Library breadcrumb.
    await page.getByRole('navigation', { name: 'Song groups' }).getByRole('button', { name: /classics/i }).click();
    await expect(page).toHaveURL(/#\/songs\/classics/);
    await expect(page.getByRole('row', { name: /für elise/i })).toBeVisible();
    await expect(page.getByRole('row', { name: /ode to joy/i })).toHaveCount(0);

    await page.getByRole('navigation', { name: 'Library path' }).getByRole('button', { name: 'Library' }).click();
    await expect(page).toHaveURL(/#\/songs\/all/);

    // Search with composer: and tag: prefixes.
    const search = page.getByRole('searchbox', { name: 'Search songs' });
    await search.fill('composer:beethoven');
    await expect(page.getByRole('row', { name: /für elise/i })).toBeVisible();
    await expect(page.getByRole('row', { name: /ode to joy/i })).toBeVisible();
    await expect(page.getByRole('row', { name: /greensleeves/i })).toHaveCount(0);

    await search.fill('tag:baroque');
    await expect(page.getByRole('row', { name: /canon in d/i })).toBeVisible();
    await search.fill('');

    // Sort by Title desc and Difficulty.
    const sortBar = page.getByRole('radiogroup', { name: 'Sort songs by' });
    await sortBar.getByRole('radio', { name: /title/i }).click();
    await expect(sortBar.getByRole('radio', { name: /title, z to a/i })).toBeVisible();
    await sortBar.getByRole('radio', { name: /difficulty/i }).click();
    await expect(sortBar.getByRole('radio', { name: /difficulty, easiest first/i })).toBeVisible();
    await sortBar.getByRole('radio', { name: /points/i }).click();
    await sortBar.getByRole('radio', { name: /last played/i }).click();
    await sortBar.getByRole('radio', { name: /play count/i }).click();
    await sortBar.getByRole('radio', { name: /rating/i }).click();
  });

  test('F10-E1 accents, emoji/long empty search, / shortcut, Space preview, and Escape closes S03 first', async ({ page, supabase: _sb }) => {
    await page.goto('/#/songs');

    // Accented query matches Für Elise.
    const search = page.getByRole('searchbox', { name: 'Search songs' });
    await search.fill('Für');
    await expect(page.getByRole('row', { name: /für elise/i })).toBeVisible();

    // Very long + emoji query shows clean empty state.
    await search.fill(`🎹 ${'longquery'.repeat(14)}`);
    await expect(page.getByText('No songs match')).toBeVisible();
    await page.getByRole('button', { name: 'Clear search' }).click();
    await expect(page.getByRole('row', { name: /ode to joy/i })).toBeVisible();

    // '/' shortcut focuses search when not typing.
    await page.locator('h1').click();
    await page.keyboard.press('/');
    await expect(search).toBeFocused();

    // Space on a focused song row toggles preview.
    const odeRow = page.getByRole('row', { name: /ode to joy/i });
    await odeRow.click();
    await odeRow.focus();
    await page.keyboard.press('Space');
    await expect(page.getByRole('region', { name: 'Ode to Joy' }).getByRole('button', { name: 'Stop preview' })).toBeVisible();
    await page.keyboard.press('Space');
    await expect(page.getByRole('region', { name: 'Ode to Joy' }).getByRole('button', { name: /^preview$/i })).toBeVisible();

    // Escape closes the S03 detail panel WITHOUT exiting /songs to /.
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/#\/songs/);
    await expect(page.getByRole('region', { name: 'Ode to Joy' })).toBeHidden();
  });
});
