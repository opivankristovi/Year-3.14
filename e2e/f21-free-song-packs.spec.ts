import { test, expect, checkA11y } from './helpers/fixtures';

/**
 * Free song packs (S19), browser path: the packs come from the copies the web app ships at /songs/<name>.mid, served here by
 * the dev server. Failures are staged by answering those requests differently. (The desktop path, GitHub through the Rust
 * shell, is covered by cargo test and the unit tests; a browser cannot reach it.)
 */
test.describe('F21 Free song packs (S19)', () => {
  test('F21-H1 lists three packs and Get pack adds the songs that are not built in, once', async ({ page, supabase: _sb }) => {
    await page.goto('/#/store');
    await expect(page.getByRole('heading', { name: 'Free song packs', level: 1 })).toBeVisible();
    for (const name of ['Warm-ups', 'Classics', 'Arcade-ready']) await expect(page.getByRole('region', { name })).toBeVisible();
    // Built-in songs are marked and have no Add button.
    const ode = page.getByRole('listitem', { name: 'Ode to Joy' });
    await expect(ode.getByText('In the app')).toBeVisible();
    await expect(ode.getByRole('button', { name: /^Add/ })).toHaveCount(0);
    await checkA11y(page);

    const warm = page.getByRole('region', { name: 'Warm-ups' });
    await warm.getByRole('button', { name: 'Get pack Warm-ups' }).click();
    await expect(warm.getByRole('status')).toContainText('1 song added to your library');
    await expect(warm.getByRole('button', { name: 'Open library' })).toBeVisible();
    await expect(warm.getByRole('listitem', { name: 'Scarborough Fair' }).getByText('In your library')).toBeVisible();

    // One song of Classics by hand, then the pack brings the other missing ones.
    const classics = page.getByRole('region', { name: 'Classics' });
    await classics.getByRole('button', { name: 'Add Clair de Lune (Opening)' }).click();
    await expect(classics.getByRole('listitem', { name: 'Clair de Lune (Opening)' }).getByText('In your library')).toBeVisible();
    await classics.getByRole('button', { name: 'Get pack Classics' }).click();
    await expect(classics.getByRole('status')).toContainText('2 songs added to your library');

    await page.goto('/#/songs');
    for (const title of ['Scarborough Fair', 'Prelude in C Major', 'Moonlight Sonata', 'Clair de Lune']) {
      await expect(page.getByRole('row', { name: new RegExp(title, 'i') })).toHaveCount(1);
    }
  });

  test('F21-E1 offline: says so, adds nothing, and Try again works once the network is back', async ({ page, supabase }) => {
    supabase.allowOfflineErrors = true;
    await page.route('**/songs/*.mid', (r) => r.abort('internetdisconnected'));
    await page.goto('/#/store');
    const arcade = page.getByRole('region', { name: 'Arcade-ready' });
    await arcade.getByRole('button', { name: 'Get pack Arcade-ready' }).click();
    await expect(arcade.getByRole('alert')).toContainText(/offline/i);
    await expect(arcade.getByRole('alert')).toContainText('Korobeiniki');
    await expect(arcade.getByRole('listitem', { name: 'Korobeiniki (Folk Dance)' }).getByText('In your library')).toHaveCount(0);

    await page.unroute('**/songs/*.mid');
    await arcade.getByRole('button', { name: 'Try again' }).click();
    await expect(arcade.getByRole('status')).toContainText('2 songs added to your library');
    await expect(arcade.getByRole('alert')).toHaveCount(0);
  });

  test('F21-E2 a missing file and an HTML page instead of MIDI are reported, and nothing broken is saved', async ({ page, supabase }) => {
    supabase.allowedHttpErrorStatuses.add(404);
    await page.route('**/songs/korobeiniki-folk-dance.mid', (r) => r.fulfill({ status: 404, body: 'nope' }));
    await page.route('**/songs/rondo-alla-turca-theme.mid', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html>Sign in</html>' }));
    await page.goto('/#/store');
    const arcade = page.getByRole('region', { name: 'Arcade-ready' });
    await arcade.getByRole('button', { name: 'Get pack Arcade-ready' }).click();
    const alert = arcade.getByRole('alert');
    await expect(alert).toBeVisible();
    await expect(alert).toContainText('Korobeiniki');
    await expect(alert).toContainText('Rondo Alla Turca');
    await expect(arcade.getByRole('status')).toContainText('2 not downloaded');
    await page.goto('/#/songs');
    await expect(page.getByRole('row', { name: /korobeiniki|rondo alla turca/i })).toHaveCount(0);
  });

  test('F21-E3 shows progress and Cancel stops the run', async ({ page, supabase: _sb }) => {
    await page.route('**/songs/*.mid', async (r) => {
      await new Promise((ok) => setTimeout(ok, 1500));
      await r.continue().catch(() => undefined);
    });
    await page.goto('/#/store');
    const classics = page.getByRole('region', { name: 'Classics' });
    await classics.getByRole('button', { name: 'Get pack Classics' }).click();
    await expect(classics.getByRole('progressbar')).toBeVisible();
    await classics.getByRole('button', { name: 'Cancel' }).click();
    await expect(classics.getByRole('status')).toContainText('Stopped');
    await expect(classics.getByRole('button', { name: 'Get pack Classics' })).toBeVisible();
  });
});
