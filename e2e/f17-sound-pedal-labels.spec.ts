import { test, expect, checkA11y } from './helpers/fixtures';

test.describe('F17 Sound, General settings, Labels, and Sustain Pedal', () => {
  test('F17-H1 Sound (S16) settings persist and Test sound runs cleanly', async ({ page, supabase: _sb }) => {
    await page.goto('/#/settings/sound');
    await expect(page.getByRole('heading', { name: /sound \(s16\)/i })).toBeVisible();
    await checkA11y(page);

    await page.getByRole('button', { name: /test sound/i }).click();
    await page.getByText('Start songs with metronome on', { exact: true }).click();
    await expect(page.getByRole('switch', { name: /start songs with metronome on/i })).toBeChecked();

    await page.reload();
    await expect(page.getByRole('switch', { name: /start songs with metronome on/i })).toBeChecked();
  });

  test('F17-H2 General (S17) hit-effect toggle, UI scale, and rebindable shortcuts persist', async ({ page, supabase: _sb }) => {
    await page.goto('/#/settings/general');
    await expect(page.getByRole('heading', { name: /general settings \(s17\)/i })).toBeVisible();
    await checkA11y(page);

    await page.getByRole('button', { name: 'Minimal', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Minimal', exact: true })).toHaveAttribute('aria-pressed', 'true');

    await page.getByRole('button', { name: /rebind pause \/ resume/i }).click();
    await page.keyboard.press('p');
    await expect(page.getByRole('button', { name: /rebind pause \/ resume: currently P/i })).toBeVisible();

    await page.reload();
    await expect(page.getByRole('button', { name: 'Minimal', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: /rebind pause \/ resume: currently P/i })).toBeVisible();

    await page.getByRole('button', { name: /reset defaults/i }).click();
    await expect(page.getByRole('button', { name: /rebind pause \/ resume: currently Space/i })).toBeVisible();
  });

  test('F17-H3 S07 Labels popover switches Fixed-Do solfège and Scale numbers', async ({ page, supabase: _sb }) => {
    await page.goto('/#/play/ks-ode?mode=melody&hand=right&speed=100');
    await page.waitForSelector('canvas', { state: 'attached' });
    const keyboard = page.getByRole('group', { name: 'Piano keyboard' });

    const pickLabel = async (title: string) => {
      await page.mouse.move(400, 400);
      await page.getByRole('button', { name: 'Labels' }).click();
      await page.getByRole('dialog', { name: 'Labels' }).getByText(title, { exact: true }).click();
      await page.keyboard.press('Escape');
    };

    await pickLabel('Fixed-Do solfège');
    await expect(keyboard.locator('[data-midi="60"]')).toContainText('Do');
    await expect(keyboard.locator('[data-midi="67"]')).toContainText('Sol');

    await pickLabel('Scale numbers');
    await expect(keyboard.locator('[data-midi="60"]')).toContainText('1');
    await expect(keyboard.locator('[data-midi="64"]')).toContainText('3');

    await pickLabel('Octave C markers');
    await expect(keyboard.locator('[data-midi="60"]')).toContainText('C4');
  });
});
