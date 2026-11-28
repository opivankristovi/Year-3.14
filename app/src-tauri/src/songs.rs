//! Free song downloads: fetches one `.mid` file from the songs address (GitHub release assets by default).
//!
//! Why the shell downloads and not the page: GitHub serves release assets through a redirect to a storage host that sends
//! no CORS headers, so a browser page cannot read them. The shell has no such limit, and the songs host then never has to
//! be in the page's CSP `connect-src`.
//!
//! The page can only name a base address and a file name. The base must be https (or http on this machine), the file name
//! must be a plain lower-case `.mid` name (no path, no `..`), the answer is capped at 2 MiB, and anything that is not a
//! MIDI file (for example an HTML error page) is refused.

use crate::sounds::valid_base;
use std::io::Read;
use std::time::Duration;

/// Largest song file accepted. The app itself refuses imports over 5 MB; the free songs are a few KB.
pub const MAX_SONG_BYTES: u64 = 2 * 1024 * 1024;

#[derive(Debug, PartialEq)]
pub enum SongError {
    Offline(String),
    Http(String),
    Unavailable(String),
}

impl SongError {
    /// `<code>: <detail>`; the page reads the code.
    pub fn wire(&self) -> String {
        match self {
            SongError::Offline(d) => format!("offline: {d}"),
            SongError::Http(d) => format!("http: {d}"),
            SongError::Unavailable(d) => format!("unavailable: {d}"),
        }
    }
}

/// A plain song file name: lower-case letters, digits and dashes, then `.mid`.
pub fn valid_song_name(name: &str) -> bool {
    let Some(stem) = name.strip_suffix(".mid") else { return false };
    !stem.is_empty()
        && stem.len() <= 80
        && !stem.starts_with('-')
        && stem.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

pub fn song_url(base: &str, name: &str) -> Result<String, SongError> {
    if !valid_base(base) {
        return Err(SongError::Unavailable("the songs address must be https".into()));
    }
    if !valid_song_name(name) {
        return Err(SongError::Unavailable("not a song file name".into()));
    }
    Ok(format!("{}/{}", base.trim().trim_end_matches('/'), name))
}

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_connect(Some(Duration::from_secs(15)))
        .timeout_recv_response(Some(Duration::from_secs(20)))
        .timeout_recv_body(Some(Duration::from_secs(60)))
        // github.com/.../releases/download/... answers 302 to the storage host, sometimes twice.
        .max_redirects(5)
        .build()
        .into()
}

/// Reads at most `MAX_SONG_BYTES + 1` bytes and refuses anything longer.
fn read_capped<R: Read>(reader: R) -> Result<Vec<u8>, SongError> {
    let mut out = Vec::new();
    reader
        .take(MAX_SONG_BYTES + 1)
        .read_to_end(&mut out)
        .map_err(|e| SongError::Offline(e.to_string()))?;
    if out.len() as u64 > MAX_SONG_BYTES {
        return Err(SongError::Http("the file is larger than a song file should be".into()));
    }
    Ok(out)
}

/// Standard MIDI files start with `MThd`.
pub fn looks_like_midi(bytes: &[u8]) -> bool {
    bytes.len() > 14 && &bytes[..4] == b"MThd"
}

pub fn fetch_song(base: &str, name: &str) -> Result<Vec<u8>, SongError> {
    let url = song_url(base, name)?;
    let resp = agent().get(&url).call().map_err(|e| match e {
        ureq::Error::StatusCode(404) => SongError::Http("not found: this song is not published yet (404)".into()),
        ureq::Error::StatusCode(code) => SongError::Http(format!("the server answered {code}")),
        other => SongError::Offline(other.to_string()),
    })?;
    let bytes = read_capped(resp.into_body().into_reader())?;
    if !looks_like_midi(&bytes) {
        return Err(SongError::Http("the server sent something that is not a MIDI file".into()));
    }
    Ok(bytes)
}

#[tauri::command]
pub async fn song_fetch(base: String, name: String) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || fetch_song(&base, &name))
        .await
        .map_err(|e| SongError::Offline(e.to_string()).wire())?
        .map(tauri::ipc::Response::new)
        .map_err(|e| e.wire())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::net::TcpListener;

    fn midi_bytes() -> Vec<u8> {
        let mut v = b"MThd\0\0\0\x06\0\x01\0\x03\x01\xe0".to_vec();
        v.extend_from_slice(b"MTrk\0\0\0\x04\0\xff\x2f\0");
        v
    }

    /// Serves each response once, in order, over loopback HTTP; returns the base address.
    fn serve(responses: Vec<(&'static str, Vec<(&'static str, String)>, Vec<u8>)>) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for (status, headers, body) in responses {
                let Ok((mut s, _)) = listener.accept() else { return };
                let mut req = [0u8; 4096];
                let _ = s.read(&mut req);
                let mut head = format!("HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n", body.len());
                for (k, v) in headers {
                    head.push_str(&format!("{k}: {v}\r\n"));
                }
                head.push_str("\r\n");
                let _ = s.write_all(head.as_bytes());
                let _ = s.write_all(&body);
            }
        });
        format!("http://127.0.0.1:{port}/releases/latest/download/")
    }

    #[test]
    fn only_plain_song_names_are_accepted() {
        assert!(valid_song_name("ode-to-joy.mid"));
        assert!(valid_song_name("prelude-in-c-major-bwv-846.mid"));
        for bad in ["", ".mid", "Ode.mid", "../x.mid", "a/b.mid", "a\\b.mid", "x.midi", "x.mid.exe", "x y.mid", "-x.mid", "x.mp3"] {
            assert!(!valid_song_name(bad), "{bad}");
        }
    }

    #[test]
    fn the_address_is_base_plus_name_and_the_base_must_be_https() {
        assert_eq!(
            song_url("https://github.com/o/r/releases/latest/download/", "a.mid").unwrap(),
            "https://github.com/o/r/releases/latest/download/a.mid"
        );
        assert_eq!(song_url("https://example.com", "a.mid").unwrap(), "https://example.com/a.mid");
        assert!(matches!(song_url("http://example.com/", "a.mid"), Err(SongError::Unavailable(_))));
        assert!(matches!(song_url("https://example.com/", "../a.mid"), Err(SongError::Unavailable(_))));
    }

    #[test]
    fn a_midi_file_is_fetched() {
        let base = serve(vec![("200 OK", vec![], midi_bytes())]);
        assert_eq!(fetch_song(&base, "x.mid").unwrap(), midi_bytes());
    }

    #[test]
    fn a_redirect_is_followed_like_github_release_assets() {
        let target = serve(vec![("200 OK", vec![], midi_bytes())]);
        let target_url = format!("{}final.mid", target);
        let base = serve(vec![("302 Found", vec![("Location", target_url)], vec![])]);
        assert_eq!(fetch_song(&base, "x.mid").unwrap(), midi_bytes());
    }

    #[test]
    fn a_missing_file_says_so_and_other_errors_carry_the_status() {
        let base = serve(vec![("404 Not Found", vec![], b"nope".to_vec()), ("500 Internal Server Error", vec![], vec![])]);
        match fetch_song(&base, "x.mid") {
            Err(SongError::Http(d)) => assert!(d.contains("404"), "{d}"),
            other => panic!("{other:?}"),
        }
        assert_eq!(fetch_song(&base, "x.mid"), Err(SongError::Http("the server answered 500".into())));
    }

    #[test]
    fn an_html_page_or_an_oversized_answer_is_refused() {
        let base = serve(vec![("200 OK", vec![], b"<!doctype html><html>sign in</html>".to_vec())]);
        assert!(matches!(fetch_song(&base, "x.mid"), Err(SongError::Http(_))));
        let mut big = midi_bytes();
        big.resize(MAX_SONG_BYTES as usize + 10, 0);
        let base = serve(vec![("200 OK", vec![], big)]);
        assert!(matches!(fetch_song(&base, "x.mid"), Err(SongError::Http(_))));
    }

    #[test]
    fn nobody_listening_counts_as_offline() {
        // Port 9 (discard) on loopback is closed on a normal machine.
        assert!(matches!(fetch_song("http://127.0.0.1:9/", "x.mid"), Err(SongError::Offline(_))));
    }

    #[test]
    fn wire_text_starts_with_the_code() {
        assert!(SongError::Offline("x".into()).wire().starts_with("offline: "));
        assert!(SongError::Http("x".into()).wire().starts_with("http: "));
        assert!(SongError::Unavailable("x".into()).wire().starts_with("unavailable: "));
    }
}
