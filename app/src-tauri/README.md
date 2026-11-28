# Year-3.14 desktop shell (Tauri v2)

Needs Rust stable + MSVC Build Tools (Windows) and WebView2. From `app/`:

- `npm run tauri:dev` runs Vite on 5173 and the shell. To open a file at launch: `npm run tauri:dev -- -- path\to\song.mid`.
- `npm run tauri:build -- --debug` builds the exe plus NSIS and MSI installers in `src-tauri/target/debug/bundle/`.
  Add `--no-bundle` for just the exe. Drop `--debug` for a release build.
- `cargo test` (in this folder) runs the Rust unit tests (folder scan, path scope, keychain chunking).
- `node scripts/gen-icon.mjs && npx tauri icon src-tauri/icons/source.png` regenerates the placeholder icon.

## What lives here

| piece | where |
| --- | --- |
| window, CSP, file association, bundle targets | `tauri.conf.json` (the window is created in `lib.rs`, `create: false`) |
| least-privilege permissions | `capabilities/default.json`; each app command needs its `allow-*` permission (`build.rs`) |
| folder pick/scan, scoped file read, OS file-open events | `src/lib.rs`, `src/scan.rs` |
| OS keychain secrets (service "Year-3.14", chunked) | `src/secrets.rs` |

The JavaScript side only talks to this through `app/src/core/platform/`.

## MIDI

Web MIDI works inside WebView2, so the web devices code is unchanged. WebView2 leaves `navigator.requestMIDIAccess()` waiting
on a permission prompt, so `lib.rs` builds the window with `on_permission_request` and allows the MIDI permission only.
Timestamps are the browser's `MIDIMessageEvent.timeStamp`, exactly as on the web. No `midir` bridge was needed.

## Not done yet

- **Code signing.** Installers are unsigned (SmartScreen will warn). Add a Windows certificate or Azure Trusted Signing under
  `bundle.windows` (`certificateThumbprint` / `signCommand`) and the updater signing key before release.
- The identifier `app.year314.desktop` and the icon are placeholders until replica-brand runs.
- Auth redirect `year314://auth/callback` must be added to the Supabase redirect allow-list.
- `connect-src` allows `https://*.supabase.co`; a custom Supabase domain needs the CSP in `tauri.conf.json` edited.
- The fs plugin was deliberately not added: all file access goes through the scoped commands in `lib.rs`, which is stricter.
