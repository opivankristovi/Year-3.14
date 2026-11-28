import { test, expect, checkA11y, signInViaCallback } from './helpers/fixtures';
import { makeShortSongMidi } from './helpers/midi';

test.describe('F14 Sign in, profile rename, outbox sync, sign out & GDPR delete (S22 & S24)', () => {
  test('F14-H1 & F14-E1 email magic link -> PKCE callback -> rename (accents) -> sync queued run -> second tab', async ({ page, context, supabase }) => {
    // Play a ranked run while signed out so it waits in the outbox.
    const midi = makeShortSongMidi({ name: 'Pre-SignIn Run', bpm: 240 });
    await page.goto('/#/settings/songs');
    await page.getByLabel('Choose MIDI files to import').setInputFiles({
      name: 'pre-signin.mid',
      mimeType: 'audio/midi',
      buffer: midi,
    });
    await expect(page.getByRole('status').filter({ hasText: '1 song added' })).toBeVisible();
    await page.goto('/#/songs');
    await page.getByRole('row', { name: /pre-signin run/i }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('radiogroup', { name: 'Play mode' }).getByText('Performance', { exact: true }).click();
    await page.getByRole('button', { name: /^play$/i }).click();
    await page.goto(`${page.url()}&autoplay=1`);
    await expect(page).toHaveURL(/#\/results\//, { timeout: 20_000 });
    await expect(page.getByText('Sign in to rank')).toBeVisible();

    // Navigate S22 -> S24, request magic link, then simulate opening the emailed PKCE callback URL.
    await page.goto('/#/profile');
    await checkA11y(page);
    await page.getByRole('button', { name: /sign in to compete/i }).click();
    await expect(page).toHaveURL(/#\/account/);
    await checkA11y(page);

    await page.getByLabel('Email address').fill('player@keystrike.test');
    await page.getByRole('button', { name: 'Email me a link' }).click();
    await expect(page.getByText('Check your inbox.')).toBeVisible();
    expect(supabase.otpRequests).toEqual(['player@keystrike.test']);

    const code = supabase.issuePkceCode(supabase.primaryUserId);
    await page.goto(`/?code=${code}#/auth/callback`);
    await expect(page).toHaveURL(/#\/account$/);
    expect(page.url()).not.toContain('code=');
    await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible();
    await checkA11y(page);

    // Queued run uploads automatically on sign-in.
    await expect.poll(() => supabase.runs.filter((r) => r.userId === supabase.primaryUserId).length).toBe(1);

    // Rename with accents + double-click Save name.
    const nameField = page.getByRole('textbox', { name: 'Display name' });
    await nameField.fill('Étude★Ace');
    const saveName = page.getByRole('button', { name: 'Save name' });
    await Promise.all([saveName.click(), saveName.click()]);
    await expect(page.getByText(/signed in as.*étude★ace/i)).toBeVisible();

    // Open second tab -> signed-in state shares storage cleanly.
    const tab2 = await context.newPage();
    await tab2.goto('/#/account');
    await expect(tab2.getByText(/signed in as.*étude★ace/i)).toBeVisible();
    await tab2.close();
  });

  test('F14-E2 expired session on upload keeps queued; offline Sign out everywhere clears local session', async ({ page, context, supabase }) => {
    await signInViaCallback(page, supabase);
    await page.goto('/#/account');

    // Invalidate server token to simulate expired session, then queue a run.
    supabase.tokens.clear();
    supabase.allowHttpStatus(401);

    const midi = makeShortSongMidi({ name: 'Expired Auth Tune', bpm: 240 });
    await page.goto('/#/settings/songs');
    await page.getByLabel('Choose MIDI files to import').setInputFiles({
      name: 'expired-auth.mid',
      mimeType: 'audio/midi',
      buffer: midi,
    });
    await expect(page.getByRole('status').filter({ hasText: '1 song added' })).toBeVisible();
    await page.goto('/#/songs');
    await page.getByRole('row', { name: /expired auth tune/i }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('radiogroup', { name: 'Play mode' }).getByText('Performance', { exact: true }).click();
    await page.getByRole('button', { name: /^play$/i }).click();
    await page.goto(`${page.url()}&autoplay=1`);
    await expect(page).toHaveURL(/#\/results\//, { timeout: 20_000 });

    await page.goto('/#/account');
    await page.getByRole('button', { name: /send now/i }).click();
    await expect(page.getByText(/sign in again to send your runs/i)).toBeVisible();

    // Offline Sign out everywhere clears local session with warning toast.
    supabase.allowOfflineErrors = true;
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Sign out everywhere' }).click();
    await expect(page.getByRole('heading', { name: 'Sign in to compete' })).toBeVisible();
    await context.setOffline(false);
    supabase.allowOfflineErrors = false;
  });

  test('F14-N1 invalid email, 429 rate limit, expired callback code, duplicate/short name, and GDPR delete account', async ({ page, supabase }) => {
    await page.goto('/#/account');

    // Invalid email.
    await page.getByLabel('Email address').fill('bad-email');
    await page.getByRole('button', { name: 'Email me a link' }).click();
    await expect(page.getByText(/enter a full email address/i)).toBeVisible();

    // 429 rate limit.
    supabase.allowHttpStatus(400, 409, 429);
    supabase.forceOtpRateLimit = true;
    await page.getByLabel('Email address').fill('ok@keystrike.test');
    await page.getByRole('button', { name: 'Email me a link' }).click();
    await expect(page.getByText(/too many emails requested/i)).toBeVisible();
    supabase.forceOtpRateLimit = false;

    // Expired/reused PKCE callback code shows error recovery screen.
    await page.getByLabel('Email address').fill('ok@keystrike.test');
    await page.getByRole('button', { name: 'Email me a link' }).click();
    await page.goto('/?code=already-used-or-expired#/auth/callback');
    await expect(page.getByText('Sign-in did not finish')).toBeVisible();
    await checkA11y(page);

    // Sign in properly, test invalid & duplicate display names, then GDPR delete account.
    await signInViaCallback(page, supabase);
    await page.getByRole('textbox', { name: 'Display name' }).fill('ab');
    await page.getByRole('button', { name: 'Save name' }).click();
    await expect(page.getByText(/names are 3 to 24 characters/i)).toBeVisible();

    await page.getByRole('textbox', { name: 'Display name' }).fill('NeonKeys'); // taken by seed player
    await page.getByRole('button', { name: 'Save name' }).click();
    await expect(page.getByText(/that name is taken/i)).toBeVisible();

    // Delete account requires exact 'DELETE', removes server user, leaves local library intact.
    await page.getByRole('button', { name: 'Delete my account' }).click();
    const dlg = page.getByRole('dialog', { name: /delete your account/i });
    await expect(dlg).toBeVisible();
    await checkA11y(page);

    await dlg.getByRole('button', { name: 'Delete account' }).click();
    await expect(dlg.getByText(/type delete in capital letters/i)).toBeVisible();

    await dlg.getByLabel('Type DELETE to confirm').fill('DELETE');
    await dlg.getByRole('button', { name: 'Delete account' }).click();
    await expect(page.getByRole('heading', { name: 'Sign in to compete' })).toBeVisible();
    expect(supabase.users.has(supabase.primaryUserId)).toBe(false);

    // Local built-in songs stay intact.
    await page.goto('/#/songs');
    await expect(page.getByRole('row', { name: /ode to joy/i })).toBeVisible();
  });
});
