//! Year-3.14 desktop shell: window, plugins and the few native commands the UI needs
//! (folder picker and scan, scoped file read, OS file-open events, OS keychain).

mod scan;
mod secrets;
mod songs;
mod sounds;

use scan::{display_path, files_from_args, read_checked, scan_checked, MidiFile, Scope};
use secrets::{KeyringBackend, Secrets};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};

/// Event the UI listens to for files opened through the OS (association, "Open with", a second launch).
const OPEN_FILE_EVENT: &str = "open-file";
const ROOTS_FILE: &str = "song-folders.json";

pub struct AppState {
    scope: Scope,
    secrets: Secrets,
    /// Files opened before the UI was listening (cold start).
    pending: Mutex<Vec<String>>,
    ready: AtomicBool,
    roots_file: Mutex<Option<PathBuf>>,
}

impl AppState {
    fn persist_roots(&self) {
        let Some(file) = self.roots_file.lock().unwrap().clone() else { return };
        let list: Vec<String> = self.scope.roots().iter().map(|p| display_path(p)).collect();
        if let Some(dir) = file.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let _ = std::fs::write(file, serde_json::to_string(&list).unwrap_or_else(|_| "[]".into()));
    }
}

#[derive(Serialize)]
struct PickedFolder {
    path: String,
    name: String,
}

fn folder_name(p: &Path) -> String {
    p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| display_path(p))
}

/// Opens the native folder picker. A picked folder joins the readable scope and is remembered across launches.
#[tauri::command]
async fn pick_folder(app: AppHandle, state: State<'_, AppState>) -> Result<Option<PickedFolder>, String> {
    use tauri_plugin_dialog::DialogExt;
    let Some(picked) = app.dialog().file().blocking_pick_folder() else { return Ok(None) };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    let canon = state.scope.allow_root(&path)?;
    state.persist_roots();
    Ok(Some(PickedFolder { path: display_path(&canon), name: folder_name(&canon) }))
}

/// Lists the .mid/.midi files under a folder the user added (recursive). Anything else is refused.
#[tauri::command]
async fn scan_midi_folder(path: String, state: State<'_, AppState>) -> Result<Vec<MidiFile>, String> {
    scan_checked(&state.scope, Path::new(&path))
}

/// Reads one MIDI file (raw bytes, no JSON) from an added folder or a file the OS opened.
#[tauri::command]
async fn read_midi_file(path: String, state: State<'_, AppState>) -> Result<tauri::ipc::Response, String> {
    read_checked(&state.scope, Path::new(&path)).map(tauri::ipc::Response::new)
}

/// Stops reading a folder (the user removed it from Song folders).
#[tauri::command]
async fn forget_folder(path: String, state: State<'_, AppState>) -> Result<(), String> {
    state.scope.forget_root(Path::new(&path));
    state.persist_roots();
    Ok(())
}

/// Called once the UI is listening for `open-file`: returns the files that arrived earlier and switches to live events.
#[tauri::command]
async fn take_pending_open_files(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    state.ready.store(true, Ordering::SeqCst);
    Ok(std::mem::take(&mut *state.pending.lock().unwrap()))
}

#[tauri::command]
async fn secret_get(key: String, state: State<'_, AppState>) -> Result<Option<String>, String> {
    state.secrets.get(&key)
}

#[tauri::command]
async fn secret_set(key: String, value: String, state: State<'_, AppState>) -> Result<(), String> {
    state.secrets.set(&key, &value)
}

#[tauri::command]
async fn secret_delete(key: String, state: State<'_, AppState>) -> Result<(), String> {
    state.secrets.delete(&key)
}

/// Registers files from the OS in the read scope and tells the UI (or queues them until it listens).
fn open_files(app: &AppHandle, files: Vec<PathBuf>) {
    let Some(state) = app.try_state::<AppState>() else { return };
    for f in files {
        let Ok(canon) = state.scope.allow_file(&f) else { continue };
        let shown = display_path(&canon);
        if state.ready.load(Ordering::SeqCst) {
            let _ = app.emit(OPEN_FILE_EVENT, shown);
        } else {
            state.pending.lock().unwrap().push(shown);
        }
    }
}

fn focus_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

pub fn run() {
    tauri::Builder::default()
        // Must be the first plugin: a second launch (double-clicking another .mid, or a year314:// link) is forwarded here.
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            open_files(app, files_from_args(&args, Some(Path::new(&cwd))));
            focus_main(app);
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(sounds::SoundJobs::default())
        .invoke_handler(tauri::generate_handler![
            pick_folder,
            scan_midi_folder,
            read_midi_file,
            forget_folder,
            take_pending_open_files,
            secret_get,
            secret_set,
            secret_delete,
            sounds::sounds_stored,
            sounds::sounds_download,
            sounds::sounds_cancel,
            sounds::sounds_read,
            sounds::sounds_remove,
            songs::song_fetch,
        ])
        .setup(|app| {
            let roots_file = app.path().app_data_dir().ok().map(|d| d.join(ROOTS_FILE));
            let saved: Vec<String> = roots_file
                .as_ref()
                .and_then(|f| std::fs::read_to_string(f).ok())
                .and_then(|s| serde_json::from_str(&s).ok())
                .unwrap_or_default();
            let scope = Scope::default();
            for r in saved {
                let _ = scope.allow_root(Path::new(&r)); // a folder that is gone simply is not readable
            }
            app.manage(AppState {
                scope,
                secrets: Secrets::new(Box::new(KeyringBackend)),
                pending: Mutex::default(),
                ready: AtomicBool::new(false),
                roots_file: Mutex::new(roots_file),
            });
            // The window is built here (config has create:false) so MIDI can be allowed: WebView2 otherwise leaves
            // navigator.requestMIDIAccess() waiting on a permission prompt. Only MIDI is granted; the rest keeps its default.
            let cfg = app.config().app.windows.first().cloned().ok_or("no window configured")?;
            tauri::WebviewWindowBuilder::from_config(app.handle(), &cfg)?
                .on_permission_request(|_, kind| match kind {
                    tauri::webview::PermissionKind::Midi => tauri::webview::PermissionResponse::Allow,
                    _ => tauri::webview::PermissionResponse::Default,
                })
                .build()?;
            // First launch: files named on the command line (a double-click on a .mid starts the app this way).
            let args: Vec<String> = std::env::args().collect();
            open_files(app.handle(), files_from_args(&args, std::env::current_dir().ok().as_deref()));
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Year-3.14");
}
