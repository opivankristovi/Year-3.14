import { test, expect, checkA11y } from './helpers/fixtures';
import { makeEmptyNotesMidi, makeShortSongMidi } from './helpers/midi';

test.describe('F03 Song sources: MIDI import and scanned folders', () => {
  test('F03-H1 import MIDI in S15 -> open S04 -> play S07 -> save result in S11', async ({ page, supabase: _sb }) => {
    const buf = makeShortSongMidi({ name: 'Imported Etude', bpm: 240 });
    await page.goto('/#/settings/songs');
    await checkA11y(page);

    await page.getByLabel('Choose MIDI files to import').setInputFiles({
      name: 'imported-etude.mid',
      mimeType: 'audio/midi',
      buffer: buf,
    });
    await expect(page.getByRole('status').filter({ hasText: '1 song added' })).toBeVisible();

    await page.goto('/#/songs');
    await page.getByRole('row', { name: /imported etude/i }).click();
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page).toHaveURL(/#\/song\/u.*\/setup/);
    await expect(page.getByRole('heading', { name: 'Imported Etude' })).toBeVisible();

    await page.getByRole('radiogroup', { name: 'Play mode' }).getByText('Practice', { exact: true }).click();
    await page.getByRole('button', { name: /^play$/i }).click();
    await expect(page).toHaveURL(/#\/play\/u/);

    // Complete all 4 notes (C4 D4 E4 F4 -> A S D F).
    for (const [note, key] of [
      ['c4', 'a'],
      ['d4', 's'],
      ['e4', 'd'],
      ['f4', 'f'],
    ] as const) {
      await expect(page.getByText(new RegExp(`waiting for ${note}`, 'i'))).toBeVisible({ timeout: 10_000 });
      await page.keyboard.press(key);
    }

    await expect(page).toHaveURL(/#\/results\//, { timeout: 15_000 });
    await expect(page.getByRole('region', { name: 'Results' })).toBeVisible();
  });

  test('F03-E1 emoji & accented filename + duplicate import idempotency', async ({ page, supabase: _sb }) => {
    const buf = makeShortSongMidi({ bpm: 200 });
    const file = {
      name: 'Café 🎹 Étude.mid',
      mimeType: 'audio/midi',
      buffer: buf,
    };

    await page.goto('/#/settings/songs');
    await page.getByLabel('Choose MIDI files to import').setInputFiles([file]);
    await expect(page.getByRole('status').filter({ hasText: '1 song added' })).toBeVisible();

    await page.getByRole('button', { name: 'Clear results' }).click();
    await page.getByLabel('Choose MIDI files to import').setInputFiles([file]);
    await expect(page.getByRole('region', { name: 'Import results' }).getByText('1 added.')).toBeVisible();

    await page.goto('/#/songs');
    await expect(page.getByRole('row', { name: /café 🎹 étude/i })).toHaveCount(1);
  });

  test('F03-E2 mocked showDirectoryPicker scans .mid, ignores .mp3/.wav, handles missing folder and removal', async ({ page, supabase: _sb }) => {
    const buf = Array.from(makeShortSongMidi({ name: 'Folder Tune' }));
    await page.addInitScript((midiBytes: number[]) => {
      let missing = false;
      const midBytes = new Uint8Array(midiBytes);
      const makeHandle = () => ({
        kind: 'directory' as const,
        name: 'MyMIDIs',
        async queryPermission() {
          return missing ? 'denied' : 'granted';
        },
        async requestPermission() {
          return missing ? 'denied' : 'granted';
        },
        async *entries() {
          yield [
            'ignore.mp3',
            { kind: 'file', name: 'ignore.mp3', async getFile() { return new File(['x'], 'ignore.mp3'); } },
          ];
          yield [
            'skip.wav',
            { kind: 'file', name: 'skip.wav', async getFile() { return new File(['x'], 'skip.wav'); } },
          ];
          yield [
            'folder-tune.mid',
            {
              kind: 'file',
              name: 'folder-tune.mid',
              async getFile() {
                return new File([midBytes], 'folder-tune.mid', { type: 'audio/midi', lastModified: 1000 });
              },
            },
          ];
        },
      });
      (window as unknown as { showDirectoryPicker: () => Promise<unknown>; __setFolderMissing: (v: boolean) => void }).showDirectoryPicker =
        async () => makeHandle();
      (window as unknown as { __setFolderMissing: (v: boolean) => void }).__setFolderMissing = (v: boolean) => {
        missing = v;
      };

      // Native FileSystemDirectoryHandle is structured-cloneable; plain mock objects with methods are not.
      const attachHandle = (val: unknown) => {
        if (val && typeof val === 'object' && 'handle' in val) {
          const rec = val as { handle: Record<string, unknown> };
          if (rec.handle && typeof rec.handle.entries !== 'function') {
            Object.assign(rec.handle, makeHandle());
          }
        }
      };
      const origPut = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (value: unknown, key?: IDBValidKey) {
        if (this.name === 'folders' && value && typeof value === 'object' && 'handle' in value) {
          const rec = value as { handle: { kind?: string; name?: string } };
          const stripped = { ...rec, handle: { kind: rec.handle?.kind ?? 'directory', name: rec.handle?.name ?? 'MyMIDIs' } };
          return key === undefined ? origPut.call(this, stripped) : origPut.call(this, stripped, key);
        }
        return key === undefined ? origPut.call(this, value) : origPut.call(this, value, key);
      };
      const origGet = IDBObjectStore.prototype.get;
      IDBObjectStore.prototype.get = function (query: IDBValidKey | IDBKeyRange) {
        const req = origGet.call(this, query);
        if (this.name === 'folders') req.addEventListener('success', () => attachHandle(req.result));
        return req;
      };
      const origGetAll = IDBObjectStore.prototype.getAll;
      IDBObjectStore.prototype.getAll = function (query?: IDBValidKey | IDBKeyRange | null, count?: number) {
        const req = origGetAll.call(this, query ?? undefined, count);
        if (this.name === 'folders') {
          req.addEventListener('success', () => {
            if (Array.isArray(req.result)) for (const r of req.result) attachHandle(r);
          });
        }
        return req;
      };
    }, buf);

    await page.goto('/#/settings/songs');
    await page.getByRole('button', { name: 'Add folder' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Added MyMIDIs' })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Song folders' }).getByText(/1 song/)).toBeVisible();

    // Verify .mid is in library and .mp3/.wav were ignored.
    await page.goto('/#/songs');
    await expect(page.getByRole('row', { name: /folder tune/i })).toBeVisible();
    await expect(page.getByRole('row', { name: /ignore|skip/i })).toHaveCount(0);

    // Simulate unreadable/offline folder on rescan, then remove folder.
    await page.goto('/#/settings/songs');
    await page.evaluate(() => (window as unknown as { __setFolderMissing: (v: boolean) => void }).__setFolderMissing(true));
    await page.getByRole('button', { name: 'Rescan' }).click();
    await expect(page.getByText('This folder cannot be found or read.')).toBeVisible();

    await page.getByRole('button', { name: 'Remove MyMIDIs' }).click();
    const dlg = page.getByRole('dialog', { name: /remove this folder/i });
    await expect(dlg).toBeVisible();
    await dlg.getByRole('button', { name: 'Remove' }).click();
    await expect(page.getByText('No song folders yet')).toBeVisible();
  });

  test('F03-E3 delete user song and hide/show built-in song', async ({ page, supabase: _sb }) => {
    const buf = makeShortSongMidi({ name: 'Delete Me Song' });
    await page.goto('/#/settings/songs');
    await page.getByLabel('Choose MIDI files to import').setInputFiles({
      name: 'delete-me.mid',
      mimeType: 'audio/midi',
      buffer: buf,
    });
    await expect(page.getByRole('status').filter({ hasText: '1 song added' })).toBeVisible();

    await page.goto('/#/songs');
    await page.getByRole('row', { name: /delete me song/i }).click();
    await page.getByRole('region', { name: 'Delete Me Song' }).getByRole('button', { name: 'Remove' }).click();
    await page.getByRole('dialog', { name: /remove this song/i }).getByRole('button', { name: 'Remove' }).click();
    await expect(page.getByRole('row', { name: /delete me song/i })).toHaveCount(0);

    // Hide a built-in song via Core API (no hide button on S03 UI, built-in restores in S15) or check S15 empty hidden list.
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('keystrike');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('meta', 'readwrite');
        tx.objectStore('meta').put({ songId: 'ks-mary', rating: null, hidden: true, playCount: 0, lastPlayedAt: null });
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      });
    });

    await page.reload();
    await expect(page.getByRole('row', { name: /mary had a little lamb/i })).toHaveCount(0);
    await page.goto('/#/settings/songs');
    const showAgain = page.getByRole('button', { name: /show.*mary had a little lamb/i });
    await showAgain.click();
    // The row leaves the hidden list once the IndexedDB write has landed; a full navigation before that can abort it.
    await expect(showAgain).toHaveCount(0);
    await page.goto('/#/songs');
    await expect(page.getByRole('row', { name: /mary had a little lamb/i })).toBeVisible();
  });

  test('F03-N1 corrupt MIDI, empty-note MIDI, and oversized >5 MB file show errors', async ({ page, supabase: _sb }) => {
    await page.goto('/#/settings/songs');
    const oversized = Buffer.alloc(5 * 1024 * 1024 + 10, 0x4d);
    await page.getByLabel('Choose MIDI files to import').setInputFiles([
      { name: 'broken.mid', mimeType: 'audio/midi', buffer: Buffer.from('not-a-midi-file') },
      { name: 'empty.mid', mimeType: 'audio/midi', buffer: makeEmptyNotesMidi() },
      { name: 'huge.mid', mimeType: 'audio/midi', buffer: oversized },
    ]);

    const list = page.getByRole('list', { name: 'Imported files' });
    await expect(list).toBeVisible();
    await expect(list.getByText(/not a readable midi file/i)).toBeVisible();
    await expect(list.getByText(/no notes found/i)).toBeVisible();
    await expect(list.getByText(/larger than 5 mb/i)).toBeVisible();
    await checkA11y(page);
  });
});
