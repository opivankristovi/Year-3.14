//! Recursive MIDI folder walk and the path scope that every file command checks.
//!
//! The walk lives here (not in JavaScript) for speed and so the WebView never needs broad file-system rights:
//! a path is only readable when it canonicalizes to somewhere inside a folder the user picked, or it is a single
//! file the OS handed to the app (file association / "Open with").

use serde::Serialize;
use std::collections::HashSet;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;

/// Files above this size are listed but marked skipped (mirrors MAX_FILE_BYTES in the web core).
pub const MAX_MIDI_BYTES: u64 = 5 * 1024 * 1024;
const MAX_DEPTH: usize = 32;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct MidiFile {
    pub path: String,
    pub name: String,
    pub size: u64,
    /// Modified time, unix milliseconds (0 when the platform cannot say).
    pub mtime: u64,
    /// Why the file will not be imported (too large), or None.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub skipped: Option<String>,
}

pub fn is_midi_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.ends_with(".mid") || lower.ends_with(".midi")
}

/// Turns the Windows verbatim form (backslash backslash ? backslash C: ...) into an ordinary drive path so the UI shows
/// familiar paths. Other forms (UNC) are left alone.
pub fn display_path(p: &Path) -> String {
    let s = p.to_string_lossy().into_owned();
    if let Some(rest) = s.strip_prefix("\\\\?\\") {
        let b = rest.as_bytes();
        if b.len() >= 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && (b[2] == b'\\' || b[2] == b'/') {
            return rest.to_string();
        }
    }
    s
}

fn has_parent_component(p: &Path) -> bool {
    p.components().any(|c| matches!(c, Component::ParentDir))
}

fn mtime_ms(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Walks `root` (already validated) and lists .mid/.midi files, sorted by path. Symlinks are not followed.
pub fn scan_dir(root: &Path) -> Result<Vec<MidiFile>, String> {
    let mut out = Vec::new();
    walk(root, 0, &mut out)?;
    out.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(out)
}

fn walk(dir: &Path, depth: usize, out: &mut Vec<MidiFile>) -> Result<(), String> {
    let entries = fs::read_dir(dir).map_err(|e| format!("cannot read {}: {e}", dir.display()))?;
    for entry in entries {
        let Ok(entry) = entry else { continue };
        let Ok(ft) = entry.file_type() else { continue };
        let path = entry.path();
        if ft.is_dir() {
            if depth < MAX_DEPTH {
                // An unreadable sub-folder must not fail the whole scan.
                let _ = walk(&path, depth + 1, out);
            }
        } else if ft.is_file() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if !is_midi_name(&name) {
                continue;
            }
            let Ok(meta) = entry.metadata() else { continue };
            let size = meta.len();
            let skipped = (size > MAX_MIDI_BYTES).then(|| "File is larger than 5 MB".to_string());
            out.push(MidiFile { path: display_path(&path), name, size, mtime: mtime_ms(&meta), skipped });
        }
    }
    Ok(())
}

/// The set of readable places. Folders are persisted by the caller; single files live for the session.
#[derive(Default)]
pub struct Scope {
    roots: Mutex<Vec<PathBuf>>,
    files: Mutex<HashSet<PathBuf>>,
}

impl Scope {
    pub fn roots(&self) -> Vec<PathBuf> {
        self.roots.lock().unwrap().clone()
    }

    /// Registers a folder the user picked. Returns its canonical path.
    pub fn allow_root(&self, path: &Path) -> Result<PathBuf, String> {
        if has_parent_component(path) {
            return Err("path must not contain '..'".into());
        }
        let c = fs::canonicalize(path).map_err(|e| format!("folder not found: {e}"))?;
        if !c.is_dir() {
            return Err("not a folder".into());
        }
        let mut roots = self.roots.lock().unwrap();
        if !roots.contains(&c) {
            roots.push(c.clone());
        }
        Ok(c)
    }

    pub fn forget_root(&self, path: &Path) {
        let c = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
        self.roots.lock().unwrap().retain(|r| r != &c);
    }

    /// Registers one file handed over by the OS.
    pub fn allow_file(&self, path: &Path) -> Result<PathBuf, String> {
        if has_parent_component(path) {
            return Err("path must not contain '..'".into());
        }
        let c = fs::canonicalize(path).map_err(|e| format!("file not found: {e}"))?;
        if !c.is_file() {
            return Err("not a file".into());
        }
        self.files.lock().unwrap().insert(c.clone());
        Ok(c)
    }

    /// Canonical path of a folder that is inside (or equal to) an allowed root.
    pub fn check_dir(&self, path: &Path) -> Result<PathBuf, String> {
        let c = self.canonical(path)?;
        if !c.is_dir() {
            return Err("not a folder".into());
        }
        if self.roots.lock().unwrap().iter().any(|r| c.starts_with(r)) {
            Ok(c)
        } else {
            Err("folder is outside the folders you added".into())
        }
    }

    /// Canonical path of a readable MIDI file: inside an allowed root or opened through the OS.
    pub fn check_file(&self, path: &Path) -> Result<PathBuf, String> {
        let c = self.canonical(path)?;
        if !c.is_file() {
            return Err("not a file".into());
        }
        if !c.file_name().map(|n| is_midi_name(&n.to_string_lossy())).unwrap_or(false) {
            return Err("only .mid and .midi files can be read".into());
        }
        let ok = self.files.lock().unwrap().contains(&c) || self.roots.lock().unwrap().iter().any(|r| c.starts_with(r));
        if ok {
            Ok(c)
        } else {
            Err("file is outside the folders you added".into())
        }
    }

    fn canonical(&self, path: &Path) -> Result<PathBuf, String> {
        if path.as_os_str().is_empty() {
            return Err("empty path".into());
        }
        if has_parent_component(path) {
            return Err("path must not contain '..'".into());
        }
        fs::canonicalize(path).map_err(|e| format!("cannot open {}: {e}", path.display()))
    }
}

/// Scans a folder after checking it against the scope.
pub fn scan_checked(scope: &Scope, folder: &Path) -> Result<Vec<MidiFile>, String> {
    let root = scope.check_dir(folder)?;
    scan_dir(&root)
}

/// Reads a MIDI file after checking it against the scope and the size cap.
pub fn read_checked(scope: &Scope, file: &Path) -> Result<Vec<u8>, String> {
    let p = scope.check_file(file)?;
    let len = fs::metadata(&p).map_err(|e| e.to_string())?.len();
    if len > MAX_MIDI_BYTES {
        return Err("File is larger than 5 MB".into());
    }
    fs::read(&p).map_err(|e| e.to_string())
}

/// MIDI files named on a command line (argv[0] is the program and is skipped). Relative paths resolve against `cwd`.
pub fn files_from_args(args: &[String], cwd: Option<&Path>) -> Vec<PathBuf> {
    args.iter()
        .skip(1)
        .filter(|a| !a.starts_with('-') && !a.contains("://") && is_midi_name(a))
        .map(|a| {
            let p = PathBuf::from(a);
            match (p.is_relative(), cwd) {
                (true, Some(c)) => c.join(p),
                _ => p,
            }
        })
        .filter(|p| p.is_file())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    fn touch(p: &Path, bytes: usize) {
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, vec![0u8; bytes]).unwrap();
    }

    fn fixture() -> tempfile::TempDir {
        let d = tempdir().unwrap();
        touch(&d.path().join("a.mid"), 10);
        touch(&d.path().join("sub/b.MIDI"), 20);
        touch(&d.path().join("sub/deep/c.Mid"), 30);
        touch(&d.path().join("notes.txt"), 5);
        touch(&d.path().join("sub/song.mp3"), 5);
        touch(&d.path().join("big.mid"), (MAX_MIDI_BYTES + 1) as usize);
        d
    }

    #[test]
    fn walks_recursively_and_filters_extensions() {
        let d = fixture();
        let files = scan_dir(&fs::canonicalize(d.path()).unwrap()).unwrap();
        let names: Vec<_> = files.iter().map(|f| f.name.as_str()).collect();
        assert_eq!(names.len(), 4, "{names:?}");
        for n in ["a.mid", "b.MIDI", "c.Mid", "big.mid"] {
            assert!(names.contains(&n), "{n} missing in {names:?}");
        }
        assert!(files.iter().all(|f| is_midi_name(&f.name)));
        assert!(files.iter().all(|f| !f.path.starts_with("\\\\?\\")));
    }

    #[test]
    fn caps_size_with_a_reason() {
        let d = fixture();
        let files = scan_dir(&fs::canonicalize(d.path()).unwrap()).unwrap();
        let big = files.iter().find(|f| f.name == "big.mid").unwrap();
        assert_eq!(big.skipped.as_deref(), Some("File is larger than 5 MB"));
        assert!(files.iter().filter(|f| f.skipped.is_some()).count() == 1);
        let small = files.iter().find(|f| f.name == "a.mid").unwrap();
        assert_eq!(small.size, 10);
        assert!(small.mtime > 0);
    }

    #[test]
    fn scan_requires_an_allowed_root() {
        let d = fixture();
        let other = tempdir().unwrap();
        let scope = Scope::default();
        assert!(scan_checked(&scope, d.path()).is_err(), "nothing allowed yet");
        scope.allow_root(d.path()).unwrap();
        assert_eq!(scan_checked(&scope, d.path()).unwrap().len(), 4);
        assert!(scan_checked(&scope, &d.path().join("sub")).is_ok(), "sub-folders of a root are fine");
        assert!(scan_checked(&scope, other.path()).is_err(), "unrelated folder");
    }

    #[test]
    fn rejects_dotdot_escapes() {
        let d = fixture();
        let outside = tempdir().unwrap();
        touch(&outside.path().join("secret.mid"), 4);
        let scope = Scope::default();
        scope.allow_root(&d.path().join("sub")).unwrap();
        // d/sub/.. resolves to the parent of the allowed root
        let escape = d.path().join("sub").join("..");
        assert!(scan_checked(&scope, &escape).is_err());
        let file_escape = d.path().join("sub").join("..").join("a.mid");
        assert!(read_checked(&scope, &file_escape).is_err());
        assert!(read_checked(&scope, &outside.path().join("secret.mid")).is_err());
        assert!(scope.allow_root(&escape).is_err(), "cannot register a path with ..");
    }

    #[test]
    fn read_checks_scope_extension_and_size() {
        let d = fixture();
        let scope = Scope::default();
        scope.allow_root(d.path()).unwrap();
        assert_eq!(read_checked(&scope, &d.path().join("a.mid")).unwrap().len(), 10);
        assert!(read_checked(&scope, &d.path().join("notes.txt")).is_err(), "not a midi file");
        assert!(read_checked(&scope, &d.path().join("big.mid")).is_err(), "too large");
        assert!(read_checked(&scope, &d.path().join("missing.mid")).is_err());
    }

    #[test]
    fn opened_files_are_readable_without_a_root() {
        let d = fixture();
        let scope = Scope::default();
        let f = d.path().join("a.mid");
        assert!(read_checked(&scope, &f).is_err());
        scope.allow_file(&f).unwrap();
        assert!(read_checked(&scope, &f).is_ok());
        assert!(read_checked(&scope, &d.path().join("sub/b.MIDI")).is_err(), "only that one file");
    }

    #[test]
    fn forget_root_revokes() {
        let d = fixture();
        let scope = Scope::default();
        scope.allow_root(d.path()).unwrap();
        scope.forget_root(d.path());
        assert!(scan_checked(&scope, d.path()).is_err());
    }

    #[test]
    fn args_pick_only_existing_midi_files() {
        let d = fixture();
        let a = d.path().join("a.mid").to_string_lossy().into_owned();
        let args = vec![
            "keystrike.exe".to_string(),
            a.clone(),
            "year314://auth/callback?code=x".to_string(),
            "--flag.mid".to_string(),
            d.path().join("notes.txt").to_string_lossy().into_owned(),
            d.path().join("nope.mid").to_string_lossy().into_owned(),
            "a.mid".to_string(),
        ];
        let files = files_from_args(&args, Some(d.path()));
        assert_eq!(files.len(), 2, "{files:?}");
        assert_eq!(files[0], PathBuf::from(&a));
        assert!(files_from_args(&["a.mid".to_string()], Some(d.path())).is_empty(), "argv[0] is the program");
    }

    #[test]
    fn display_path_strips_verbatim_prefix() {
        assert_eq!(display_path(Path::new("\\\\?\\C:\\Music\\a.mid")), "C:\\Music\\a.mid");
        assert_eq!(display_path(Path::new("\\\\?\\UNC\\srv\\share\\a.mid")), "\\\\?\\UNC\\srv\\share\\a.mid");
        assert_eq!(display_path(Path::new("/tmp/a.mid")), "/tmp/a.mid");
    }
}
