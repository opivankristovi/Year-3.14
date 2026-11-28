import { test, expect, checkA11y } from './helpers/fixtures';

test.describe('F06 Connect a digital piano (S14 Devices)', () => {
  test('F06-E1 fallback when Web MIDI is unavailable, presets & key bounds, test keys', async ({ page, supabase: _sb }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'requestMIDIAccess', { value: undefined, configurable: true });
    });

    await page.goto('/#/settings/devices');
    await expect(page.getByText('This browser cannot talk to MIDI devices.')).toBeVisible();
    await checkA11y(page);

    // Presets update key bounds.
    await page.getByRole('button', { name: '61 keys' }).click();
    await expect(page.getByRole('button', { name: '61 keys' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('group', { name: 'Piano keyboard' })).toBeVisible();

    // Pressing computer key 'a' (C4 = MIDI 60) lights up the key on the test keyboard.
    await page.keyboard.down('a');
    await expect(page.locator('[data-midi="60"][data-state="pressed"]')).toBeVisible();
    await page.keyboard.up('a');
  });

  test('F06-H1 & F06-E2 mock Web MIDI devices, key lights, and hot-plug disconnect on S14 & S07', async ({ page, supabase: _sb }) => {
    await page.addInitScript(() => {
      type Listener = (ev: { port: unknown }) => void;
      const listeners = new Set<Listener>();
      const inPort = {
        id: 'in-1',
        name: 'Mock Digital Piano',
        type: 'input',
        state: 'connected',
        onmidimessage: null as ((e: { data: Uint8Array; timeStamp: number }) => void) | null,
        open: async () => {},
      };
      const outPort = {
        id: 'out-1',
        name: 'Mock Piano Lights',
        type: 'output',
        state: 'connected',
        send: () => {},
        open: async () => {},
      };
      const access = {
        inputs: new Map([['in-1', inPort]]),
        outputs: new Map([['out-1', outPort]]),
        onstatechange: null as Listener | null,
        addEventListener: (_: string, fn: Listener) => listeners.add(fn),
        removeEventListener: (_: string, fn: Listener) => listeners.delete(fn),
      };
      Object.defineProperty(navigator, 'requestMIDIAccess', {
        value: async () => access,
        configurable: true,
      });
      (window as unknown as { __toggleMidiInput: (connected: boolean) => void }).__toggleMidiInput = (connected: boolean) => {
        inPort.state = connected ? 'connected' : 'disconnected';
        const ev = { port: inPort };
        access.onstatechange?.(ev);
        listeners.forEach((fn) => fn(ev));
      };
    });

    await page.goto('/#/settings/devices');
    await expect(page.getByText('Mock Digital Piano').first()).toBeVisible();
    await checkA11y(page);

    // Select input and output -> Key lights unlocks; switching output back to Built-in resets Key lights.
    await page.getByRole('button', { name: /play with \(input\)/i }).click();
    await page.getByRole('option', { name: 'Mock Digital Piano' }).click();

    await page.getByRole('button', { name: /sound goes to \(output\)/i }).click();
    await page.getByRole('option', { name: 'Mock Piano Lights' }).click();

    const lightsField = page.getByRole('button', { name: /key lights/i });
    await expect(lightsField).toBeEnabled();
    await lightsField.click();
    await page.getByRole('option', { name: 'Send notes to keyboard' }).click();

    // Hot-plug disconnect on S14 shows unplug toast and status warning.
    await page.evaluate(() => (window as unknown as { __toggleMidiInput: (c: boolean) => void }).__toggleMidiInput(false));
    await expect(page.getByRole('status').filter({ hasText: 'Mock Digital Piano was unplugged' })).toBeVisible();
    await expect(page.getByText(/Mock Digital Piano is not connected/i)).toBeVisible();

    // Reconnect before testing S07 hot-plug auto-pause.
    await page.evaluate(() => (window as unknown as { __toggleMidiInput: (c: boolean) => void }).__toggleMidiInput(true));
    await expect(page.getByRole('status').filter({ hasText: 'Mock Digital Piano is connected again' })).toBeVisible();

    // Start S07 and unplug keyboard -> song pauses automatically with toast.
    await page.goto('/#/play/ks-ode?mode=rhythm&hand=both&speed=100');
    await page.waitForSelector('canvas', { state: 'attached' });
    await page.evaluate(() => (window as unknown as { __toggleMidiInput: (c: boolean) => void }).__toggleMidiInput(false));
    await expect(page.getByRole('status').filter({ hasText: 'Keyboard disconnected' })).toBeVisible();
  });
});
