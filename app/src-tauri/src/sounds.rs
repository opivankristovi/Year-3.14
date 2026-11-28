//! Downloaded sound sets (the General MIDI bank), kept in the app data folder.
//!
//! Why the shell downloads and not the page: the file (148 MB) streams straight to disk instead of through the
//! webview's memory, is hashed while it arrives, and the sound host never needs to be in the page's CSP `connect-src`.
//!
//! What may be downloaded is fixed at build time: the manifest the web app also ships (`public/sounds/manifest.json`)
//! is embedded here, so the page can only pick a set by id and a base address. File names, sizes and SHA-256 values
//! come from the embedded copy, never from the page. A file is written as `<name>.part` and renamed into place only
//! after its size and hash match; a `.part` found at the start of a download is a leftover and is deleted, so an
//! interrupted download always restarts from zero.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

const MANIFEST: &str = include_str!("../../public/sounds/manifest.json");
const CHUNK: usize = 64 * 1024;
/// Progress is sent about this often (bytes), not on every chunk.
const PROGRESS_EVERY: u64 = 512 * 1024;

#[derive(Deserialize, Clone, Debug)]
pub struct FileSpec {
    pub name: String,
    pub path: String,
    pub bytes: u64,
    pub sha256: String,
}

#[derive(Deserialize, Clone, Debug)]
pub struct SetSpec {
    pub id: String,
    #[serde(default)]
    pub bundled: bool,
    #[serde(default)]
    pub files: Vec<FileSpec>,
}

#[derive(Deserialize)]
struct Manifest {
    sets: Vec<SetSpec>,
}

#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
pub struct Progress {
    pub done: u64,
    pub total: u64,
}

/// A failure the UI can word for a player. `wire()` is `<code>: <detail>`; the page reads the code.
#[derive(Debug, PartialEq)]
pub enum SoundError {
    Cancelled,
    Offline(String),
    Http(String),
    Size,
    Hash,
    Space(String),
    Unavailable(String),
}

impl SoundError {
    pub fn wire(&self) -> String {
        match self {
            SoundError::Cancelled => "cancelled: download cancelled".into(),
            SoundError::Offline(d) => format!("offline: {d}"),
            SoundError::Http(d) => format!("http: {d}"),
            SoundError::Size => "size: the file is not the size the manifest names".into(),
            SoundError::Hash => "hash: the file does not match its SHA-256".into(),
            SoundError::Space(d) => format!("space: {d}"),
            SoundError::Unavailable(d) => format!("unavailable: {d}"),
        }
    }
}

/// Looks a downloadable set up in a manifest.
pub fn set_spec(manifest_json: &str, id: &str) -> Result<SetSpec, SoundError> {
    let m: Manifest = serde_json::from_str(manifest_json).map_err(|e| SoundError::Unavailable(e.to_string()))?;
    m.sets
        .into_iter()
        .find(|s| s.id == id && !s.bundled && !s.files.is_empty())
        .ok_or_else(|| SoundError::Unavailable(format!("no downloadable sound set named {id}")))
}

fn embedded_set(id: &str) -> Result<SetSpec, SoundError> {
    set_spec(MANIFEST, id)
}

/// A base address must be https, or http on this machine (the dev server and tests).
pub fn valid_base(base: &str) -> bool {
    let b = base.trim();
    if let Some(rest) = b.strip_prefix("https://") {
        return !rest.is_empty() && !rest.starts_with('/');
    }
    if let Some(rest) = b.strip_prefix("http://") {
        let host = if rest.starts_with('[') {
            rest.find(']').map(|i| &rest[..=i]).unwrap_or("")
        } else {
            rest.split(['/', ':']).next().unwrap_or("")
        };
        return matches!(host, "localhost" | "127.0.0.1" | "[::1]");
    }
    false
}

pub fn set_dir(root: &Path, id: &str) -> PathBuf {
    root.join("sounds").join(id)
}

/// Total size of the set when every file is present at its manifest size; None otherwise. A file only gets its final
/// name after its hash matched, so presence at the right size means "downloaded and verified".
pub fn stored_bytes(dir: &Path, spec: &SetSpec) -> Option<u64> {
    let mut total = 0;
    for f in &spec.files {
        let len = fs::metadata(dir.join(&f.name)).ok()?.len();
        if len != f.bytes {
            return None;
        }
        total += len;
    }
    Some(total)
}

fn hex(digest: &[u8]) -> String {
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

/// Streams `reader` into `<dir>/<name>.part`, checking size and SHA-256, and renames it into place on success.
/// `progress` gets the bytes received for this file. Leaves no `.part` behind on any failure or cancel.
pub fn write_verified<R: Read>(
    mut reader: R,
    dir: &Path,
    spec: &FileSpec,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(u64),
) -> Result<(), SoundError> {
    fs::create_dir_all(dir).map_err(|e| SoundError::Space(e.to_string()))?;
    let part = dir.join(format!("{}.part", spec.name));
    let dest = dir.join(&spec.name);
    let _ = fs::remove_file(&part); // a leftover from an interrupted run is never trusted or continued

    let mut run = || -> Result<(), SoundError> {
        let mut out = fs::File::create(&part).map_err(|e| SoundError::Space(e.to_string()))?;
        let mut hasher = Sha256::new();
        let mut buf = vec![0u8; CHUNK];
        let mut total: u64 = 0;
        loop {
            if cancel.load(Ordering::SeqCst) {
                return Err(SoundError::Cancelled);
            }
            let n = reader.read(&mut buf).map_err(|e| SoundError::Offline(e.to_string()))?;
            if n == 0 {
                break;
            }
            total += n as u64;
            if total > spec.bytes {
                return Err(SoundError::Size);
            }
            hasher.update(&buf[..n]);
            out.write_all(&buf[..n]).map_err(|e| SoundError::Space(e.to_string()))?;
            progress(total);
        }
        out.flush().map_err(|e| SoundError::Space(e.to_string()))?;
        out.sync_all().map_err(|e| SoundError::Space(e.to_string()))?;
        drop(out);
        if total != spec.bytes {
            return Err(SoundError::Size);
        }
        if hex(&hasher.finalize()) != spec.sha256.to_lowercase() {
            return Err(SoundError::Hash);
        }
        fs::rename(&part, &dest).map_err(|e| SoundError::Space(e.to_string()))
    };
    let result = run();
    if result.is_err() {
        let _ = fs::remove_file(&part);
    }
    result
}

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_connect(Some(Duration::from_secs(20)))
        .timeout_recv_response(Some(Duration::from_secs(30)))
        // Upper bound for the whole body, so a stalled connection ends instead of hanging for ever (148 MB in an hour is 40 KB/s).
        .timeout_recv_body(Some(Duration::from_secs(3600)))
        .max_redirects(3)
        .build()
        .into()
}

/// Downloads every file of a set from `base`, verifying each. On any failure the whole set is removed.
pub fn download_set(
    spec: &SetSpec,
    base: &str,
    dir: &Path,
    cancel: &AtomicBool,
    on_progress: &mut dyn FnMut(Progress),
) -> Result<(), SoundError> {
    if !valid_base(base) {
        return Err(SoundError::Unavailable("the sound address must be https".into()));
    }
    let total: u64 = spec.files.iter().map(|f| f.bytes).sum();
    let mut before = 0u64;
    let mut last_sent = 0u64;
    let result = (|| -> Result<(), SoundError> {
        for f in &spec.files {
            let url = format!("{}/{}", base.trim().trim_end_matches('/'), f.path);
            let resp = agent().get(&url).call().map_err(|e| match e {
                ureq::Error::StatusCode(code) => SoundError::Http(format!("the server answered {code}")),
                other => SoundError::Offline(other.to_string()),
            })?;
            let reader = resp.into_body().into_reader();
            write_verified(reader, dir, f, cancel, &mut |got| {
                let done = before + got;
                if done - last_sent >= PROGRESS_EVERY || done == total {
                    last_sent = done;
                    on_progress(Progress { done, total });
                }
            })?;
            before += f.bytes;
        }
        Ok(())
    })();
    if result.is_err() {
        remove_set(dir, spec);
    }
    result
}

/// Deletes a set's files and any `.part` left over.
pub fn remove_set(dir: &Path, spec: &SetSpec) {
    for f in &spec.files {
        let _ = fs::remove_file(dir.join(&f.name));
        let _ = fs::remove_file(dir.join(format!("{}.part", f.name)));
    }
    let _ = fs::remove_dir(dir); // only if empty
}

/// Reads one stored file, checking its hash again so a file damaged on disk is never handed to the synth.
pub fn read_verified(dir: &Path, spec: &SetSpec, file_name: &str) -> Result<Vec<u8>, SoundError> {
    let f = spec
        .files
        .iter()
        .find(|f| f.name == file_name)
        .ok_or_else(|| SoundError::Unavailable(format!("{file_name} is not part of the set")))?;
    let bytes = fs::read(dir.join(&f.name)).map_err(|e| SoundError::Unavailable(e.to_string()))?;
    if bytes.len() as u64 != f.bytes || hex(&Sha256::digest(&bytes)) != f.sha256.to_lowercase() {
        remove_set(dir, spec);
        return Err(SoundError::Hash);
    }
    Ok(bytes)
}

/// Download jobs in flight, by set id, each with its cancel flag.
#[derive(Default)]
pub struct SoundJobs(Mutex<HashMap<String, Arc<AtomicBool>>>);

impl SoundJobs {
    fn start(&self, id: &str) -> Result<Arc<AtomicBool>, SoundError> {
        let mut jobs = self.0.lock().unwrap();
        if let Some(old) = jobs.get(id) {
            // The previous attempt was cancelled but is still waiting on the network: let it finish stopping first.
            old.store(true, Ordering::SeqCst);
            return Err(SoundError::Http("the previous download is still stopping; try again in a moment".into()));
        }
        let flag = Arc::new(AtomicBool::new(false));
        jobs.insert(id.to_string(), flag.clone());
        Ok(flag)
    }
    fn finish(&self, id: &str) {
        self.0.lock().unwrap().remove(id);
    }
    pub fn cancel(&self, id: &str) {
        if let Some(f) = self.0.lock().unwrap().get(id) {
            f.store(true, Ordering::SeqCst);
        }
    }
}

// ----------------------------------------------------------------------------------------------- commands

use tauri::ipc::{Channel, Response};
use tauri::{AppHandle, Manager, State};

fn data_root(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map_err(|e| SoundError::Space(e.to_string()).wire())
}

/// Bytes of the verified set on this machine, or null.
#[tauri::command]
pub async fn sounds_stored(app: AppHandle, set_id: String) -> Result<Option<u64>, String> {
    let spec = embedded_set(&set_id).map_err(|e| e.wire())?;
    Ok(stored_bytes(&set_dir(&data_root(&app)?, &set_id), &spec))
}

/// Downloads and verifies a set, reporting progress on `on_progress`. Only the player's explicit yes calls this.
#[tauri::command]
pub async fn sounds_download(
    app: AppHandle,
    jobs: State<'_, SoundJobs>,
    set_id: String,
    base: String,
    on_progress: Channel<Progress>,
) -> Result<(), String> {
    let spec = embedded_set(&set_id).map_err(|e| e.wire())?;
    let dir = set_dir(&data_root(&app)?, &set_id);
    let flag = jobs.start(&set_id).map_err(|e| e.wire())?;
    let result = tauri::async_runtime::spawn_blocking(move || {
        download_set(&spec, &base, &dir, &flag, &mut |p| {
            let _ = on_progress.send(p);
        })
    })
    .await;
    jobs.finish(&set_id);
    match result {
        Ok(r) => r.map_err(|e| e.wire()),
        Err(e) => Err(SoundError::Offline(e.to_string()).wire()),
    }
}

/// Stops a running download; the partial file is deleted by the download itself.
#[tauri::command]
pub async fn sounds_cancel(jobs: State<'_, SoundJobs>, set_id: String) -> Result<(), String> {
    jobs.cancel(&set_id);
    Ok(())
}

/// The bytes of one stored file (raw, not JSON), after checking its hash again.
#[tauri::command]
pub async fn sounds_read(app: AppHandle, set_id: String, file_name: String) -> Result<Response, String> {
    let spec = embedded_set(&set_id).map_err(|e| e.wire())?;
    let dir = set_dir(&data_root(&app)?, &set_id);
    let bytes = tauri::async_runtime::spawn_blocking(move || read_verified(&dir, &spec, &file_name))
        .await
        .map_err(|e| SoundError::Offline(e.to_string()).wire())?
        .map_err(|e| e.wire())?;
    Ok(Response::new(bytes))
}

/// Deletes the set (and any partial download).
#[tauri::command]
pub async fn sounds_remove(app: AppHandle, jobs: State<'_, SoundJobs>, set_id: String) -> Result<(), String> {
    let spec = embedded_set(&set_id).map_err(|e| e.wire())?;
    jobs.cancel(&set_id);
    remove_set(&set_dir(&data_root(&app)?, &set_id), &spec);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Cursor, Write};
    use std::net::TcpListener;
    use tempfile::tempdir;

    fn spec_for(data: &[u8]) -> FileSpec {
        FileSpec { name: "bank.sf2".into(), path: "gm/bank.sf2".into(), bytes: data.len() as u64, sha256: hex(&Sha256::digest(data)) }
    }
    fn set_of(data: &[u8]) -> SetSpec {
        SetSpec { id: "gm".into(), bundled: false, files: vec![spec_for(data)] }
    }
    fn pattern(n: usize) -> Vec<u8> {
        (0..n).map(|i| (i.wrapping_mul(31) % 251) as u8).collect()
    }
    fn no_progress() -> impl FnMut(u64) {
        |_| {}
    }

    #[test]
    fn embedded_manifest_names_the_general_midi_set_with_a_pinned_hash() {
        let s = set_spec(MANIFEST, "gm").unwrap();
        assert_eq!(s.files.len(), 1);
        assert_eq!(s.files[0].sha256.len(), 64);
        assert!(s.files[0].bytes > 100_000_000);
        assert!(matches!(set_spec(MANIFEST, "salamander"), Err(SoundError::Unavailable(_))), "bundled sets are not downloadable");
        assert!(matches!(set_spec(MANIFEST, "../x"), Err(SoundError::Unavailable(_))));
    }

    #[test]
    fn base_must_be_https_or_loopback_http() {
        assert!(valid_base("https://sounds.example.com"));
        assert!(valid_base("http://localhost:5173/sounds"));
        assert!(valid_base("http://127.0.0.1:9/x"));
        assert!(valid_base("http://[::1]:8080/s"));
        assert!(!valid_base("http://example.com"));
        assert!(!valid_base("http://localhost.evil.com"));
        assert!(!valid_base("file:///C:/x"));
        assert!(!valid_base("/sounds"));
        assert!(!valid_base(""));
    }

    #[test]
    fn a_matching_download_is_renamed_into_place_with_no_part_left() {
        let dir = tempdir().unwrap();
        let data = pattern(300_000);
        let spec = spec_for(&data);
        let mut seen = 0;
        write_verified(Cursor::new(data.clone()), dir.path(), &spec, &AtomicBool::new(false), &mut |n| seen = n).unwrap();
        assert_eq!(seen, data.len() as u64);
        assert_eq!(fs::read(dir.path().join("bank.sf2")).unwrap(), data);
        assert!(!dir.path().join("bank.sf2.part").exists());
        assert_eq!(stored_bytes(dir.path(), &set_of(&data)), Some(data.len() as u64));
    }

    #[test]
    fn a_wrong_hash_is_refused_and_nothing_is_kept() {
        let dir = tempdir().unwrap();
        let data = pattern(100_000);
        let mut spec = spec_for(&data);
        let mut other = data.clone();
        other[10] ^= 0xff; // same size, different content
        spec.sha256 = hex(&Sha256::digest(&other));
        let r = write_verified(Cursor::new(data), dir.path(), &spec, &AtomicBool::new(false), &mut no_progress());
        assert_eq!(r, Err(SoundError::Hash));
        assert!(!dir.path().join("bank.sf2").exists());
        assert!(!dir.path().join("bank.sf2.part").exists());
    }

    #[test]
    fn too_long_and_too_short_downloads_are_refused() {
        let dir = tempdir().unwrap();
        let data = pattern(100_000);
        let spec = spec_for(&data);
        let mut long = data.clone();
        long.push(1);
        assert_eq!(write_verified(Cursor::new(long), dir.path(), &spec, &AtomicBool::new(false), &mut no_progress()), Err(SoundError::Size));
        assert_eq!(write_verified(Cursor::new(data[..99_999].to_vec()), dir.path(), &spec, &AtomicBool::new(false), &mut no_progress()), Err(SoundError::Size));
        assert!(!dir.path().join("bank.sf2").exists());
        assert!(!dir.path().join("bank.sf2.part").exists());
    }

    /// A reader that raises the cancel flag after its first chunk, like a player pressing Cancel mid-download.
    struct CancelsAfterFirst<'a> {
        inner: Cursor<Vec<u8>>,
        flag: &'a AtomicBool,
    }
    impl Read for CancelsAfterFirst<'_> {
        fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
            let n = self.inner.read(buf)?;
            self.flag.store(true, Ordering::SeqCst);
            Ok(n)
        }
    }

    #[test]
    fn cancel_deletes_the_partial_file_and_a_new_download_starts_clean() {
        let dir = tempdir().unwrap();
        let data = pattern(500_000);
        let spec = spec_for(&data);
        let flag = AtomicBool::new(false);
        let r = write_verified(CancelsAfterFirst { inner: Cursor::new(data.clone()), flag: &flag }, dir.path(), &spec, &flag, &mut no_progress());
        assert_eq!(r, Err(SoundError::Cancelled));
        assert!(!dir.path().join("bank.sf2.part").exists());
        assert!(!dir.path().join("bank.sf2").exists());
        // Restart: a stale part (as after a crash) is thrown away, not continued.
        fs::write(dir.path().join("bank.sf2.part"), b"half a file from a crash").unwrap();
        write_verified(Cursor::new(data.clone()), dir.path(), &spec, &AtomicBool::new(false), &mut no_progress()).unwrap();
        assert_eq!(fs::read(dir.path().join("bank.sf2")).unwrap(), data);
        assert!(!dir.path().join("bank.sf2.part").exists());
    }

    #[test]
    fn stored_needs_every_file_at_its_exact_size() {
        let dir = tempdir().unwrap();
        let data = pattern(1000);
        let set = set_of(&data);
        assert_eq!(stored_bytes(dir.path(), &set), None);
        fs::write(dir.path().join("bank.sf2"), &data[..999]).unwrap();
        assert_eq!(stored_bytes(dir.path(), &set), None);
        fs::write(dir.path().join("bank.sf2"), &data).unwrap();
        assert_eq!(stored_bytes(dir.path(), &set), Some(1000));
    }

    #[test]
    fn a_file_damaged_on_disk_is_not_handed_out_and_is_removed() {
        let dir = tempdir().unwrap();
        let data = pattern(5000);
        let set = set_of(&data);
        fs::write(dir.path().join("bank.sf2"), &data).unwrap();
        assert_eq!(read_verified(dir.path(), &set, "bank.sf2").unwrap(), data);
        let mut bad = data.clone();
        bad[7] ^= 1;
        fs::write(dir.path().join("bank.sf2"), &bad).unwrap();
        assert_eq!(read_verified(dir.path(), &set, "bank.sf2"), Err(SoundError::Hash));
        assert_eq!(stored_bytes(dir.path(), &set), None);
        assert!(matches!(read_verified(dir.path(), &set, "other.sf2"), Err(SoundError::Unavailable(_))));
    }

    #[test]
    fn a_job_for_a_set_cannot_start_twice() {
        let jobs = SoundJobs::default();
        let flag = jobs.start("gm").unwrap();
        assert!(jobs.start("gm").is_err());
        assert!(flag.load(Ordering::SeqCst), "the second request asks the first to stop");
        jobs.finish("gm");
        assert!(jobs.start("gm").is_ok());
    }

    /// Serves `body` once over loopback HTTP, with `status` and the given content type, and returns the base address.
    fn serve_once(status: &'static str, body: Vec<u8>) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        std::thread::spawn(move || {
            if let Ok((mut s, _)) = listener.accept() {
                let mut req = [0u8; 2048];
                let _ = s.read(&mut req);
                let head = format!("HTTP/1.1 {status}\r\nContent-Type: application/octet-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
                let _ = s.write_all(head.as_bytes());
                let _ = s.write_all(&body);
            }
        });
        format!("http://127.0.0.1:{port}")
    }

    #[test]
    fn downloads_a_12_mb_file_over_http_and_verifies_it() {
        let dir = tempdir().unwrap();
        let data = pattern(12 * 1024 * 1024); // past any default body limit of an HTTP client
        let set = set_of(&data);
        let base = serve_once("200 OK", data.clone());
        let mut last = Progress { done: 0, total: 0 };
        download_set(&set, &base, dir.path(), &AtomicBool::new(false), &mut |p| last = p).unwrap();
        assert_eq!(last.done, data.len() as u64);
        assert_eq!(stored_bytes(dir.path(), &set), Some(data.len() as u64));
    }

    #[test]
    fn a_corrupt_http_download_removes_the_whole_set() {
        let dir = tempdir().unwrap();
        let data = pattern(200_000);
        let set = set_of(&data);
        let mut bad = data.clone();
        bad[100] ^= 0x55;
        let base = serve_once("200 OK", bad);
        let r = download_set(&set, &base, dir.path(), &AtomicBool::new(false), &mut |_| {});
        assert_eq!(r, Err(SoundError::Hash));
        assert_eq!(stored_bytes(dir.path(), &set), None);
        assert!(!dir.path().join("bank.sf2.part").exists());
    }

    #[test]
    fn http_errors_and_unreachable_hosts_are_reported_not_stored() {
        let dir = tempdir().unwrap();
        let set = set_of(&pattern(10));
        let base = serve_once("404 Not Found", b"nope".to_vec());
        assert!(matches!(download_set(&set, &base, dir.path(), &AtomicBool::new(false), &mut |_| {}), Err(SoundError::Http(_))));
        // Nothing is listening on a port we just closed.
        let closed = {
            let l = TcpListener::bind("127.0.0.1:0").unwrap();
            format!("http://127.0.0.1:{}", l.local_addr().unwrap().port())
        };
        assert!(matches!(download_set(&set, &closed, dir.path(), &AtomicBool::new(false), &mut |_| {}), Err(SoundError::Offline(_))));
        assert!(matches!(download_set(&set, "http://example.com", dir.path(), &AtomicBool::new(false), &mut |_| {}), Err(SoundError::Unavailable(_))));
        assert_eq!(stored_bytes(dir.path(), &set), None);
    }
}
