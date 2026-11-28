//! Secret storage in the OS keychain (Windows Credential Manager, macOS Keychain, Secret Service), service "Keystrike".
//!
//! Windows limits one credential to 2560 bytes, and a Supabase session is bigger than that, so values are split into
//! chunks: the entry `key` holds a manifest ("chunks:N") and `key#i` holds the pieces. Nothing is stored anywhere else.

pub const SERVICE: &str = "Keystrike";
/// Characters per chunk. UTF-16 on Windows doubles this; 800 chars stay well under the 2560-byte limit.
const CHUNK_CHARS: usize = 800;
const MAX_KEY_LEN: usize = 256;
const MAX_VALUE_CHARS: usize = 64 * 1024;

/// One flat entry per name. The real one is the keychain; tests use `MemoryBackend`.
pub trait RawBackend: Send + Sync {
    fn get(&self, name: &str) -> Result<Option<String>, String>;
    fn set(&self, name: &str, value: &str) -> Result<(), String>;
    fn delete(&self, name: &str) -> Result<(), String>;
}

pub struct KeyringBackend;

impl KeyringBackend {
    fn entry(name: &str) -> Result<keyring::Entry, String> {
        keyring::Entry::new(SERVICE, name).map_err(|e| e.to_string())
    }
}

impl RawBackend for KeyringBackend {
    fn get(&self, name: &str) -> Result<Option<String>, String> {
        match Self::entry(name)?.get_password() {
            Ok(v) => Ok(Some(v)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }
    fn set(&self, name: &str, value: &str) -> Result<(), String> {
        Self::entry(name)?.set_password(value).map_err(|e| e.to_string())
    }
    fn delete(&self, name: &str) -> Result<(), String> {
        match Self::entry(name)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(e.to_string()),
        }
    }
}

#[cfg(test)]
#[derive(Default)]
pub struct MemoryBackend(std::sync::Mutex<std::collections::HashMap<String, String>>);

#[cfg(test)]
impl MemoryBackend {
    pub fn len(&self) -> usize {
        self.0.lock().unwrap().len()
    }
}

#[cfg(test)]
impl RawBackend for MemoryBackend {
    fn get(&self, name: &str) -> Result<Option<String>, String> {
        Ok(self.0.lock().unwrap().get(name).cloned())
    }
    fn set(&self, name: &str, value: &str) -> Result<(), String> {
        self.0.lock().unwrap().insert(name.to_string(), value.to_string());
        Ok(())
    }
    fn delete(&self, name: &str) -> Result<(), String> {
        self.0.lock().unwrap().remove(name);
        Ok(())
    }
}

pub struct Secrets {
    backend: Box<dyn RawBackend>,
    chunk: usize,
}

impl Secrets {
    pub fn new(backend: Box<dyn RawBackend>) -> Self {
        Secrets { backend, chunk: CHUNK_CHARS }
    }

    #[cfg(test)]
    fn with_chunk(backend: Box<dyn RawBackend>, chunk: usize) -> Self {
        Secrets { backend, chunk }
    }

    fn check_key(key: &str) -> Result<(), String> {
        if key.is_empty() || key.len() > MAX_KEY_LEN || key.contains('#') {
            return Err("invalid secret name".into());
        }
        Ok(())
    }

    fn chunk_count(manifest: &str) -> Option<usize> {
        manifest.strip_prefix("chunks:")?.parse().ok()
    }

    pub fn get(&self, key: &str) -> Result<Option<String>, String> {
        Self::check_key(key)?;
        let Some(m) = self.backend.get(key)? else { return Ok(None) };
        let Some(n) = Self::chunk_count(&m) else { return Ok(Some(m)) };
        let mut out = String::new();
        for i in 0..n {
            match self.backend.get(&format!("{key}#{i}"))? {
                Some(p) => out.push_str(&p),
                None => return Ok(None), // a torn write reads as "not set" rather than a corrupt value
            }
        }
        Ok(Some(out))
    }

    pub fn set(&self, key: &str, value: &str) -> Result<(), String> {
        Self::check_key(key)?;
        if value.chars().count() > MAX_VALUE_CHARS {
            return Err("secret is too large".into());
        }
        self.delete(key)?;
        let chars: Vec<char> = value.chars().collect();
        // A value that looks like a manifest is chunked too, so it can never be misread.
        if chars.len() <= self.chunk && !value.starts_with("chunks:") {
            return self.backend.set(key, value);
        }
        let pieces: Vec<String> = chars.chunks(self.chunk).map(|c| c.iter().collect()).collect();
        for (i, p) in pieces.iter().enumerate() {
            self.backend.set(&format!("{key}#{i}"), p)?;
        }
        // The manifest goes last so a reader never sees it without its pieces.
        self.backend.set(key, &format!("chunks:{}", pieces.len()))
    }

    pub fn delete(&self, key: &str) -> Result<(), String> {
        Self::check_key(key)?;
        if let Some(m) = self.backend.get(key)? {
            if let Some(n) = Self::chunk_count(&m) {
                for i in 0..n {
                    self.backend.delete(&format!("{key}#{i}"))?;
                }
            }
        }
        self.backend.delete(key)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    struct Shared(Arc<MemoryBackend>);
    impl RawBackend for Shared {
        fn get(&self, n: &str) -> Result<Option<String>, String> {
            self.0.get(n)
        }
        fn set(&self, n: &str, v: &str) -> Result<(), String> {
            self.0.set(n, v)
        }
        fn delete(&self, n: &str) -> Result<(), String> {
            self.0.delete(n)
        }
    }

    fn store(chunk: usize) -> (Secrets, Arc<MemoryBackend>) {
        let mem = Arc::new(MemoryBackend::default());
        (Secrets::with_chunk(Box::new(Shared(mem.clone())), chunk), mem)
    }

    #[test]
    fn round_trip_missing_and_delete() {
        let (s, _) = store(10);
        assert_eq!(s.get("k").unwrap(), None);
        s.set("k", "hello").unwrap();
        assert_eq!(s.get("k").unwrap().as_deref(), Some("hello"));
        s.set("k", "again").unwrap();
        assert_eq!(s.get("k").unwrap().as_deref(), Some("again"));
        s.delete("k").unwrap();
        assert_eq!(s.get("k").unwrap(), None);
        s.delete("k").unwrap(); // deleting a missing key is fine
    }

    #[test]
    fn long_values_are_chunked_and_cleaned_up() {
        let (s, mem) = store(10);
        let v: String = (0..95).map(|i| char::from(b'a' + (i % 26) as u8)).collect();
        s.set("sb.auth", &v).unwrap();
        assert_eq!(mem.len(), 11, "10 pieces and the manifest");
        assert_eq!(s.get("sb.auth").unwrap().as_deref(), Some(v.as_str()));
        s.set("sb.auth", "short").unwrap();
        assert_eq!(mem.len(), 1, "old pieces removed when the value shrinks");
        s.set("sb.auth", &v).unwrap();
        s.delete("sb.auth").unwrap();
        assert_eq!(mem.len(), 0);
    }

    #[test]
    fn unicode_and_manifest_lookalikes_survive() {
        let (s, _) = store(4);
        s.set("u", "héllo wörld ✓ 音楽").unwrap();
        assert_eq!(s.get("u").unwrap().as_deref(), Some("héllo wörld ✓ 音楽"));
        s.set("m", "chunks:3").unwrap();
        assert_eq!(s.get("m").unwrap().as_deref(), Some("chunks:3"));
    }

    #[test]
    fn torn_write_reads_as_missing() {
        let (s, mem) = store(4);
        s.set("k", "0123456789").unwrap();
        mem.delete("k#1").unwrap();
        assert_eq!(s.get("k").unwrap(), None);
    }

    #[test]
    fn rejects_bad_keys_and_huge_values() {
        let (s, _) = store(10);
        assert!(s.set("", "x").is_err());
        assert!(s.get("a#b").is_err());
        assert!(s.set("k", &"x".repeat(MAX_VALUE_CHARS + 1)).is_err());
    }
}
