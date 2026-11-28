fn main() {
    // Listing the app's own commands makes each one need an explicit permission in capabilities/default.json.
    let manifest = tauri_build::AppManifest::new().commands(&[
        "pick_folder",
        "scan_midi_folder",
        "read_midi_file",
        "forget_folder",
        "take_pending_open_files",
        "secret_get",
        "secret_set",
        "secret_delete",
        "sounds_stored",
        "sounds_download",
        "sounds_cancel",
        "sounds_read",
        "sounds_remove",
        "song_fetch",
    ]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest)).expect("failed to run tauri-build");
}
