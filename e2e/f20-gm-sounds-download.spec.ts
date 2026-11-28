import { createHash } from 'node:crypto';
import type { Page } from '@playwright/test';
import { test, expect, checkA11y } from './helpers/fixtures';

/**
 * The 148 MB General MIDI set is downloaded on first use. These tests never fetch it: the manifest and the file are
 * answered by the test with a 600 KB stand-in whose size and SHA-256 the test puts in the manifest.
 */
const FAKE = Buffer.from(Array.from({ length: 600_000 }, (_, i) => (i * 31 + 7) % 251));
const FAKE_SHA = createHash('sha256').update(FAKE).digest('hex');
const MANIFEST = {
  schema: 1,
  sets: [
    { id: 'salamander', name: 'Salamander Grand Piano + GM Voices', bundled: true },
    {
      id: 'gm',
      name: 'General MIDI (FluidR3)',
      bundled: false,
      files: [{ name: 'FluidR3_GM.sf2', path: 'gm/FluidR3_GM.sf2', bytes: FAKE.length, sha256: FAKE_SHA }],
    },
  ],
};

interface Serve {
  body?: Buffer;
  delayMs?: number;
  abort?: boolean;
}

/** Answers the sound manifest and the GM file; returns a counter of GM file requests. */
async function serveSounds(page: Page, serve: Serve = {}) {
  const hits = { gm: 0 };
  await page.route('**/sounds/manifest.json', (r) => r.fulfill({ json: MANIFEST }));
  await page.route('**/sounds/gm/FluidR3_GM.sf2', async (r) => {
    hits.gm++;
    if (serve.abort) return r.abort('internetdisconnected');
    if (serve.delayMs) await new Promise((ok) => setTimeout(ok, serve.delayMs));
    await r.fulfill({ body: serve.body ?? FAKE, contentType: 'application/octet-stream' }).catch(() => undefined);
  });
  return hits;
}

const gmSection = (page: Page) => page.getByRole('region', { name: 'General MIDI sounds' });

test.describe('F20 General MIDI sounds download on first use (S16)', () => {
  test('F20-H1 shows "Not downloaded", asks before anything is fetched, and "Not now" fetches nothing', async ({ page, supabase: _sb }) => {
    const hits = await serveSounds(page);
    await page.goto('/#/settings/sound');
    await expect(page.getByRole('heading', { name: /sound \(s16\)/i })).toBeVisible();
    await expect(gmSection(page).getByText('Not downloaded')).toBeVisible();
    await checkA11y(page);

    await gmSection(page).getByRole('button', { name: /^download/i }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: /download general midi sounds \(1 MB\)\?/i })).toBeVisible();
    await expect(dialog).toContainText(/metered/i);
    await checkA11y(page);
    await dialog.getByRole('button', { name: 'Not now' }).click();

    await expect(dialog).toBeHidden();
    await expect(gmSection(page).getByText('Not downloaded')).toBeVisible();
    expect(hits.gm).toBe(0);
    // The set is not inside the app, so choosing it is offered but it is never fetched without a yes.
    await page.reload();
    await expect(gmSection(page).getByText('Not downloaded')).toBeVisible();
    expect(hits.gm).toBe(0);
  });

  test('F20-H2 downloads after consent, verifies it, shows "Stored", survives a reload, and Remove frees it', async ({ page, supabase: _sb }) => {
    const hits = await serveSounds(page);
    await page.goto('/#/settings/sound');
    await gmSection(page).getByRole('button', { name: /^download/i }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Download', exact: true }).click();

    await expect(gmSection(page).getByText('Stored: 1 MB')).toBeVisible();
    expect(hits.gm).toBe(1);
    await checkA11y(page);

    await page.reload();
    await expect(gmSection(page).getByText('Stored: 1 MB')).toBeVisible();
    expect(hits.gm).toBe(1);

    await gmSection(page).getByRole('button', { name: 'Remove' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: /remove the general midi sounds/i })).toBeVisible();
    await dialog.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(gmSection(page).getByText('Not downloaded')).toBeVisible();
    await page.reload();
    await expect(gmSection(page).getByText('Not downloaded')).toBeVisible();
  });

  test('F20-H3 choosing the General MIDI set asks first, then selects it once downloaded; playing still works', async ({ page, supabase: _sb }) => {
    const hits = await serveSounds(page);
    await page.goto('/#/settings/sound');
    await page.getByRole('button', { name: /sound set/i }).click();
    await page.getByRole('option', { name: /general midi \(fluidr3\): not downloaded/i }).click();
    expect(hits.gm).toBe(0);
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: /download general midi sounds/i })).toBeVisible();
    await dialog.getByRole('button', { name: 'Download', exact: true }).click();

    await expect(gmSection(page).getByText('Stored: 1 MB')).toBeVisible();
    await expect(page.getByRole('button', { name: /sound set/i })).toContainText('General MIDI (FluidR3)');

    // The stand-in is not a real SoundFont, so the synth cannot load it: the sound test must still play (piano / built-in synth).
    await page.getByRole('button', { name: /test sound/i }).click();
    await expect(page.getByRole('button', { name: /test sound/i })).toBeEnabled();

    await page.reload();
    await expect(page.getByRole('button', { name: /sound set/i })).toContainText('General MIDI (FluidR3)');
    await expect(gmSection(page).getByText('Stored: 1 MB')).toBeVisible();
  });

  test('F20-E1 a download that does not match its SHA-256 is thrown away and says so', async ({ page, supabase: _sb }) => {
    const wrong = Buffer.from(FAKE);
    wrong[1234] ^= 0xff;
    await serveSounds(page, { body: wrong });
    await page.goto('/#/settings/sound');
    await gmSection(page).getByRole('button', { name: /^download/i }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Download', exact: true }).click();

    await expect(gmSection(page).getByRole('alert')).toContainText(/checksum/i);
    await expect(gmSection(page).getByText('Not downloaded')).toBeVisible();
    await expect(gmSection(page).getByText(/^Stored/)).toHaveCount(0);
  });

  test('F20-E2 offline: a clear message, nothing stored, and the built-in sounds still play', async ({ page, supabase }) => {
    supabase.allowOfflineErrors = true;
    await serveSounds(page, { abort: true });
    await page.goto('/#/settings/sound');
    await gmSection(page).getByRole('button', { name: /^download/i }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Download', exact: true }).click();

    await expect(gmSection(page).getByRole('alert')).toContainText(/offline/i);
    await expect(gmSection(page).getByText('Not downloaded')).toBeVisible();
    await page.getByRole('button', { name: /test sound/i }).click();
    await expect(page.getByRole('button', { name: /test sound/i })).toBeEnabled();
  });

  test('F20-E3 Cancel stops a running download and nothing is kept', async ({ page, supabase: _sb }) => {
    await serveSounds(page, { delayMs: 4000 });
    await page.goto('/#/settings/sound');
    await gmSection(page).getByRole('button', { name: /^download/i }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Download', exact: true }).click();

    await expect(gmSection(page).getByRole('progressbar', { name: /downloading general midi sounds/i })).toBeVisible();
    await gmSection(page).getByRole('button', { name: 'Cancel download' }).click();
    await expect(gmSection(page).getByText('Not downloaded')).toBeVisible();
    await expect(gmSection(page).getByRole('alert')).toHaveCount(0);
    await page.waitForTimeout(500);
    await expect(gmSection(page).getByText(/^Stored/)).toHaveCount(0);
  });
});
