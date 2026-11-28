import { test, expect, checkA11y } from './helpers/fixtures';
import { makeWideSingleTrackMidi } from './helpers/midi';

test.describe('F05 Assign hands, colours, and instruments (S05 & S06)', () => {
  test('F05-H1 & F05-E3 change hand, Auto colours, mute, copy to part, reset, and save', async ({ page, supabase: _sb }) => {
    await page.goto('/#/song/ks-ode/parts');
    await checkA11y(page);

    const rh = page.getByRole('region', { name: /part 1: right hand/i });
    const lh = page.getByRole('region', { name: /part 2: left hand/i });

    // Swap right hand to Left, toggle sound off, copy to part 2, then Reset part 2.
    await rh.getByRole('radiogroup', { name: 'Hand' }).getByText('Left', { exact: true }).click();
    await rh.getByText('Sound on', { exact: true }).click();
    await expect(rh.getByRole('switch', { name: /sound off/i })).toBeVisible();

    await rh.getByRole('button', { name: /copy settings from right hand/i }).click();
    await page.getByRole('menuitem', { name: /copy to left hand/i }).click();
    await expect(lh.getByRole('radio', { name: 'Left' })).toBeChecked();

    await lh.getByRole('button', { name: /reset left hand to defaults/i }).click();
    await expect(lh.getByRole('radio', { name: 'Left' })).toBeChecked(); // LH default is Left
    await expect(lh.getByRole('switch', { name: /sound on/i })).toBeVisible();

    await page.getByRole('button', { name: 'Auto colours' }).click();
    await page.getByRole('button', { name: /^save$/i }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Parts saved' })).toBeVisible();

    await page.reload();
    await expect(page.getByRole('region', { name: /part 1: right hand/i }).getByRole('radio', { name: 'Left' })).toBeChecked();
  });

  test('F05-E1 1-track wide piano defaults to Custom with S06 Split link', async ({ page, supabase: _sb }) => {
    await page.goto('/#/settings/songs');
    await page.getByLabel('Choose MIDI files to import').setInputFiles({
      name: 'wide-solo.mid',
      mimeType: 'audio/midi',
      buffer: makeWideSingleTrackMidi({ name: 'Wide Solo', includeDrums: true }),
    });
    await expect(page.getByRole('status').filter({ hasText: '1 song added' })).toBeVisible();

    await page.goto('/#/songs');
    await page.getByRole('row', { name: /wide solo/i }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('link', { name: /hands, colours and instruments/i }).click();

    await expect(page.getByRole('region', { name: /part 1: solo piano/i }).getByRole('radio', { name: 'Custom' })).toBeChecked();
    await page.getByRole('link', { name: /split this part/i }).click();
    await expect(page).toHaveURL(/#\/song\/.*\/parts\/0\/split/);
    await expect(page.getByRole('heading', { name: 'Hand splitter' })).toBeVisible();
    await checkA11y(page);

    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page).toHaveURL(/#\/song\/.*\/parts$/);
  });

  test('F05-E2 unsaved changes dialog intercepts Back and Escape cleanly', async ({ page, supabase: _sb }) => {
    await page.goto('/#/song/ks-mary/parts');
    const rh = page.getByRole('region', { name: /part 1: right hand/i });
    await rh.getByRole('radiogroup', { name: 'Hand' }).getByText('Background', { exact: true }).click();
    await expect(page.getByText('Unsaved changes')).toBeVisible();

    // Escape opens Save your changes? dialog -> Keep editing.
    await page.keyboard.press('Escape');
    const dlg = page.getByRole('dialog', { name: 'Save your changes?' });
    await expect(dlg).toBeVisible();
    await checkA11y(page);
    await dlg.getByRole('button', { name: 'Keep editing' }).click();
    await expect(dlg).toBeHidden();

    // Back button opens dialog -> Discard changes returns to setup and reverts edit.
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(dlg).toBeVisible();
    await dlg.getByRole('button', { name: 'Discard changes' }).click();
    await expect(page).toHaveURL(/#\/song\/ks-mary\/setup/);

    await page.getByRole('link', { name: /hands, colours and instruments/i }).click();
    await expect(page.getByRole('region', { name: /part 1: right hand/i }).getByRole('radio', { name: 'Right' })).toBeChecked();

    // Edit again -> Save and go back persists.
    await page.getByRole('region', { name: /part 1: right hand/i }).getByRole('radiogroup', { name: 'Hand' }).getByText('Background', { exact: true }).click();
    await page.getByRole('button', { name: 'Back' }).click();
    await page.getByRole('dialog', { name: 'Save your changes?' }).getByRole('button', { name: 'Save and go back' }).click();
    await expect(page).toHaveURL(/#\/song\/ks-mary\/setup/);
    await expect(page.getByRole('radio', { name: /^right/i })).toBeDisabled();
  });
});
