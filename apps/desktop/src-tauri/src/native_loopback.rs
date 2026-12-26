//! P03 loopback reply transport. A validated envelope is not an Account session.
use super::{Request, read_callback};
use std::{
    io::{self, Read, Write},
    net::{Ipv4Addr, Shutdown, SocketAddr, SocketAddrV4, TcpListener, TcpStream},
    sync::{
        Arc,
        atomic::{AtomicU8, Ordering},
    },
    thread,
    time::{Duration, Instant},
};
use tauri::Url;

const CALLBACK_PATH: &str = "/oauth/native/callback";
const MAX_HEAD: usize = 4096;
const MAX_BODY: usize = 128;
const MAX_ATTEMPT: Duration = Duration::from_secs(600);
const RETURN_PAGE: &str = include_str!("native_return.html");
const PEER_LIMIT: Duration = Duration::from_millis(300);
const POLL: Duration = Duration::from_millis(5);
const REPLY_LIMIT: Duration = Duration::from_millis(200);
const PENDING: u8 = 0;
const CANCELLED: u8 = 1;
const ACCEPTED: u8 = 2;
const FINISHED: u8 = 3;

#[derive(Debug, Eq, PartialEq)]
pub(crate) enum TransportError {
    Config,
    Io,
    Cancelled,
    Expired,
}

// No Debug, Clone, Serialize, tracing, or IPC. Only a later trusted Rust
// exchange could use this value, together with the pending PKCE verifier.
pub(crate) struct ReplyCode(String);

#[cfg(all(
    windows,
    any(feature = "native-account", feature = "native-account-lab")
))]
impl ReplyCode {
    pub(crate) fn as_str(&self) -> &str {
        &self.0
    }
}

#[derive(Clone)]
pub(crate) struct Cancel(Arc<AtomicU8>);

impl Cancel {
    pub(crate) fn cancel(&self) -> bool {
        self.0
            .compare_exchange(PENDING, CANCELLED, Ordering::AcqRel, Ordering::Acquire)
            .is_ok()
    }
}

pub(crate) struct Loopback {
    listener: TcpListener,
    addr: SocketAddrV4,
    consent_origin: String,
    expected_state: String,
    deadline: Instant,
    status: Cancel,
}

impl Drop for Loopback {
    fn drop(&mut self) {
        let _ =
            self.status
                .0
                .compare_exchange(PENDING, FINISHED, Ordering::AcqRel, Ordering::Acquire);
    }
}

impl Loopback {
    pub(crate) fn bind(
        consent_origin: &str,
        expected_state: &str,
        lifetime: Duration,
    ) -> Result<Self, TransportError> {
        // WHATWG canonical origin matches Account's new URL(origin).origin.
        if consent_origin.len() > 512
            || lifetime.is_zero()
            || lifetime > MAX_ATTEMPT
            || expected_state.len() != 43
            || !expected_state
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'))
        {
            return Err(TransportError::Config);
        }
        let parsed = Url::parse(consent_origin).map_err(|_| TransportError::Config)?;
        if (parsed.scheme() != "https" && !cfg!(feature = "native-account-dev"))
            || parsed.origin().ascii_serialization() != consent_origin
        {
            return Err(TransportError::Config);
        }

        let listener = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0))
            .map_err(|_| TransportError::Io)?;
        listener
            .set_nonblocking(true)
            .map_err(|_| TransportError::Io)?;
        let addr = match listener.local_addr().map_err(|_| TransportError::Io)? {
            SocketAddr::V4(addr) if *addr.ip() == Ipv4Addr::LOCALHOST && addr.port() >= 1024 => {
                addr
            }
            _ => return Err(TransportError::Io),
        };
        Ok(Self {
            listener,
            addr,
            consent_origin: consent_origin.to_owned(),
            expected_state: expected_state.to_owned(),
            deadline: Instant::now() + lifetime,
            status: Cancel(Arc::new(AtomicU8::new(PENDING))),
        })
    }

    pub(crate) fn callback_url(&self) -> String {
        format!("http://{}{CALLBACK_PATH}", self.addr)
    }

    pub(crate) fn cancellation(&self) -> Cancel {
        self.status.clone()
    }

    fn check_pending(&self) -> Result<(), TransportError> {
        if self.status.0.load(Ordering::Acquire) == CANCELLED {
            return Err(TransportError::Cancelled);
        }
        if Instant::now() >= self.deadline {
            return match self.status.0.compare_exchange(
                PENDING,
                FINISHED,
                Ordering::AcqRel,
                Ordering::Acquire,
            ) {
                Err(CANCELLED) => Err(TransportError::Cancelled),
                _ => Err(TransportError::Expired),
            };
        }
        Ok(())
    }

    pub(crate) fn wait(self) -> Result<ReplyCode, TransportError> {
        loop {
            self.check_pending()?;
            match self.listener.accept() {
                Ok((mut stream, peer)) => {
                    if stream.set_nonblocking(true).is_err() {
                        continue;
                    }
                    if let Some((code, language)) = self.read_peer(&mut stream, peer)? {
                        self.check_pending()?;
                        self.status
                            .0
                            .compare_exchange(
                                PENDING,
                                ACCEPTED,
                                Ordering::AcqRel,
                                Ordering::Acquire,
                            )
                            .map_err(|_| TransportError::Cancelled)?;
                        // Close acceptance before acknowledging. An existing
                        // backlog connection cannot yield another callback.
                        drop(self);
                        respond(stream, Some(language));
                        return Ok(code);
                    }
                    respond(stream, None);
                }
                Err(e) if e.kind() == io::ErrorKind::WouldBlock => thread::sleep(POLL),
                Err(e)
                    if matches!(
                        e.kind(),
                        io::ErrorKind::Interrupted
                            | io::ErrorKind::ConnectionAborted
                            | io::ErrorKind::ConnectionReset
                    ) =>
                {
                    continue;
                }
                Err(_) => return Err(TransportError::Io),
            }
        }
    }

    fn read_peer(
        &self,
        stream: &mut TcpStream,
        peer: SocketAddr,
    ) -> Result<Option<(ReplyCode, Language)>, TransportError> {
        let deadline = self.deadline.min(Instant::now() + PEER_LIMIT);
        let mut frame = [0; MAX_HEAD + MAX_BODY];
        let mut used = 0;
        loop {
            self.check_pending()?;
            if Instant::now() >= deadline {
                return Ok(None);
            }
            match envelope(&frame[..used]) {
                Ok(Some(env)) => {
                    let parsed = read_callback(
                        Request {
                            peer: peer.ip(),
                            authority: env.host,
                            method: env.method,
                            target: env.target,
                            origin: env.origin,
                            content_type: env.content_type,
                            body: env.body,
                        },
                        self.addr.port(),
                        &self.consent_origin,
                    );
                    let Ok(callback) = parsed else {
                        return Ok(None);
                    };
                    if callback.state != self.expected_state {
                        return Ok(None);
                    }
                    return Ok(Some((
                        ReplyCode(callback.code.to_owned()),
                        Language::accepted(env.language),
                    )));
                }
                Ok(None) if used < frame.len() => {}
                _ => return Ok(None),
            }
            match stream.read(&mut frame[used..]) {
                Ok(0) => return Ok(None),
                Ok(n) => used += n,
                Err(e) if e.kind() == io::ErrorKind::WouldBlock => thread::sleep(POLL),
                Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                Err(_) => return Ok(None),
            }
        }
    }
}

struct Envelope<'a> {
    method: &'a str,
    target: &'a str,
    host: &'a str,
    origin: &'a str,
    content_type: &'a str,
    language: &'a str,
    body: &'a [u8],
}

fn envelope(buffer: &[u8]) -> Result<Option<Envelope<'_>>, ()> {
    let Some(head) = buffer.windows(4).position(|w| w == b"\r\n\r\n") else {
        return if buffer.len() < MAX_HEAD {
            Ok(None)
        } else {
            Err(())
        };
    };
    if head + 4 > MAX_HEAD {
        return Err(());
    }
    let text = std::str::from_utf8(&buffer[..head]).map_err(|_| ())?;
    let mut lines = text.split("\r\n");
    let mut request = lines.next().ok_or(())?.split(' ');
    let method = request.next().ok_or(())?;
    let target = request.next().ok_or(())?;
    if request.next() != Some("HTTP/1.1") || request.next().is_some() {
        return Err(());
    }
    let mut host = None;
    let mut origin = None;
    let mut content_type = None;
    let mut length = None;
    let mut language = "";
    for line in lines {
        let (name, val) = line.split_once(':').ok_or(())?;
        if name.is_empty()
            || !name
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"!#$%&'*+-.^_`|~".contains(&c))
            || !val
                .bytes()
                .all(|c| c == b'\t' || (b' '..=b'~').contains(&c))
        {
            return Err(());
        }
        let val = val.trim_matches([' ', '\t']);
        let field = match name.to_ascii_lowercase().as_str() {
            "host" => &mut host,
            "origin" => &mut origin,
            "content-type" => &mut content_type,
            "content-length" => &mut length,
            "accept-language" => {
                language = val;
                continue;
            }
            // Fixed-length, non-proxied POST only. Browser cookies are not needed.
            "transfer-encoding" | "content-encoding" | "expect" | "forwarded"
            | "x-forwarded-host" | "x-forwarded-for" | "x-forwarded-proto" | "cookie"
            | "authorization" => return Err(()),
            _ => continue,
        };
        if field.replace(val).is_some() {
            return Err(());
        }
    }
    let (host, origin, content_type, len) = (
        host.ok_or(())?,
        origin.ok_or(())?,
        content_type.ok_or(())?,
        length.ok_or(())?,
    );
    if len.is_empty() || len.len() > 3 || !len.bytes().all(|n| n.is_ascii_digit()) {
        return Err(());
    }
    let len: usize = len.parse().map_err(|_| ())?;
    if len > MAX_BODY {
        return Err(());
    }
    let body = &buffer[head + 4..];
    match body.len().cmp(&len) {
        std::cmp::Ordering::Less => Ok(None),
        std::cmp::Ordering::Greater => Err(()),
        std::cmp::Ordering::Equal => Ok(Some(Envelope {
            method,
            target,
            host,
            origin,
            content_type,
            language,
            body,
        })),
    }
}

#[derive(Clone, Copy)]
enum Language {
    En,
    Uk,
    De,
    Es,
    Fr,
    Ru,
}

impl Language {
    fn accepted(header: &str) -> Self {
        header
            .split(',')
            .find_map(|part| {
                let tag = part.split(';').next()?.trim();
                let code = tag.split('-').next()?.to_ascii_lowercase();
                match code.as_str() {
                    "en" => Some(Self::En),
                    "uk" => Some(Self::Uk),
                    "de" => Some(Self::De),
                    "es" => Some(Self::Es),
                    "fr" => Some(Self::Fr),
                    "ru" | "be" | "kk" => Some(Self::Ru),
                    _ => None,
                }
            })
            .unwrap_or(Self::En)
    }

    fn page(self) -> String {
        let (lang, title, text) = match self {
            Self::En => (
                "en",
                "Done",
                "Return to Genyxo Desktop. You can close this tab.",
            ),
            Self::Uk => (
                "uk",
                "Готово",
                "Поверніться в Genyxo Desktop. Вкладку можна закрити.",
            ),
            Self::De => (
                "de",
                "Fertig",
                "Geh zurück zu Genyxo Desktop. Du kannst diesen Tab schließen.",
            ),
            Self::Es => (
                "es",
                "Listo",
                "Vuelve a Genyxo Desktop. Puedes cerrar esta pestaña.",
            ),
            Self::Fr => (
                "fr",
                "C’est fait",
                "Revenez dans Genyxo Desktop. Vous pouvez fermer cet onglet.",
            ),
            Self::Ru => (
                "ru",
                "Готово",
                "Вернитесь в Genyxo Desktop. Вкладку можно закрыть.",
            ),
        };
        RETURN_PAGE
            .trim_end()
            .replace("{lang}", lang)
            .replace("{title}", title)
            .replace("{text}", text)
    }
}

fn respond(mut stream: TcpStream, accepted: Option<Language>) {
    let reply = match accepted {
        Some(language) => {
            let page = language.page();
            format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'\r\nReferrer-Policy: no-referrer\r\nX-Content-Type-Options: nosniff\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{page}",
                page.len()
            )
        }
        None => "HTTP/1.1 400 Bad Request\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: 0\r\n\r\n".to_owned(),
    };
    let mut bytes = reply.as_bytes();
    let deadline = Instant::now() + REPLY_LIMIT;
    while !bytes.is_empty() && Instant::now() < deadline {
        match stream.write(bytes) {
            Ok(0) => break,
            Ok(n) => bytes = &bytes[n..],
            Err(err) if err.kind() == io::ErrorKind::WouldBlock => thread::sleep(POLL),
            Err(err) if err.kind() == io::ErrorKind::Interrupted => continue,
            Err(_) => break,
        }
    }
    let _ = stream.shutdown(Shutdown::Both);
}

#[cfg(test)]
mod tests {
    use super::*;

    const ORIGIN: &str = "https://account.fixture.invalid";
    const CODE: &str = "abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG";
    const STATE: &str = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcdefg";
    const LIMIT: Duration = Duration::from_secs(2);

    fn request(addr: SocketAddrV4, body: &str) -> String {
        format!(
            "POST {CALLBACK_PATH} HTTP/1.1\r\nHost: {addr}\r\nOrigin: {ORIGIN}\r\nContent-Type: application/x-www-form-urlencoded\r\nContent-Length: {}\r\n\r\n{body}",
            body.len()
        )
    }

    fn connect(addr: SocketAddrV4) -> TcpStream {
        let stream = TcpStream::connect_timeout(&SocketAddr::V4(addr), LIMIT).unwrap();
        stream.set_read_timeout(Some(LIMIT)).unwrap();
        stream.set_write_timeout(Some(LIMIT)).unwrap();
        stream
    }

    fn send(addr: SocketAddrV4, request: &[u8]) -> String {
        let mut stream = connect(addr);
        stream.write_all(request).unwrap();
        // Early framing rejection may already have closed the peer.
        let _ = stream.shutdown(Shutdown::Write);
        let mut reply = String::new();
        // Rejected oversized requests can be reset when unread data is drained by the OS.
        let _ = stream.read_to_string(&mut reply);
        reply
    }

    // Only for opt-in integration QA; no OS profile or trust changes.
    #[cfg(windows)]
    #[test]
    #[ignore = "requires locally installed Edge and the web test dependencies"]
    fn edge_submits_approved_form_to_real_windows_listener() {
        use std::{os::windows::process::CommandExt, path::Path, process::Command};
        let helper = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../web/tests/windows-native-callback.mjs");
        assert!(helper.is_file(), "Checkout with apps/web/tests required.");
        let pending = Loopback::bind(ORIGIN, STATE, Duration::from_secs(30)).unwrap();
        let target = pending.callback_url();
        let worker = thread::spawn(move || pending.wait());
        // These are fixed public test strings; no credential is used.
        let status = Command::new("node")
            .arg("--experimental-strip-types")
            .arg(helper)
            .args([ORIGIN, &target, STATE, CODE])
            .creation_flags(0x0800_0000)
            .status()
            .expect("run the bounded local browser fixture");
        assert!(status.success(), "local browser did not complete the POST");
        assert!(
            worker
                .join()
                .unwrap()
                .is_ok_and(|response| response.0 == CODE)
        );
    }

    #[test]
    fn return_page_follows_the_browser_language() {
        for (header, lang) in [
            ("uk-UA,uk;q=0.9,en;q=0.8", "uk"),
            ("pl,de;q=0.5", "de"),
            ("be", "ru"),
            ("", "en"),
        ] {
            let page = Language::accepted(header).page();
            assert!(page.contains(&format!("<html lang=\"{lang}\">")));
            for placeholder in ["{lang}", "{title}", "{text}"] {
                assert!(!page.contains(placeholder));
            }
        }
    }

    #[test]
    fn accepts_one_exact_post_on_ephemeral_ipv4_and_rejects_late_duplicate() {
        let pending = Loopback::bind(ORIGIN, STATE, LIMIT).unwrap();
        let addr = pending.addr;
        assert_eq!(*addr.ip(), Ipv4Addr::LOCALHOST);
        assert_eq!(
            pending.callback_url(),
            format!("http://127.0.0.1:{}{CALLBACK_PATH}", addr.port())
        );
        let handle = pending.cancellation();
        let worker = thread::spawn(move || pending.wait());
        let body = format!("state={STATE}&code={CODE}");
        let packet = request(addr, &body);
        let reply = send(addr, packet.as_bytes());
        assert!(reply.starts_with("HTTP/1.1 200 OK\r\n"));
        assert!(reply.contains("Cache-Control: no-store\r\n"));
        assert!(!reply.contains(CODE) && !reply.contains(STATE));
        let (head, body) = reply.split_once("\r\n\r\n").unwrap();
        assert!(head.contains(&format!("Content-Length: {}", body.len())));
        assert!(body.contains("<html lang=\"en\">") && body.contains("Genyxo Desktop"));
        let accepted = worker.join().unwrap().unwrap();
        assert!(accepted.0 == CODE);
        assert!(!handle.cancel());
        assert!(TcpStream::connect_timeout(&SocketAddr::V4(addr), LIMIT).is_err());
    }

    #[test]
    fn refuses_unrelated_malformed_and_oversized_without_consuming_attempt() {
        let pending = Loopback::bind(ORIGIN, STATE, Duration::from_secs(5)).unwrap();
        let addr = pending.addr;
        let worker = thread::spawn(move || pending.wait());
        let body = format!("code={CODE}&state={STATE}");
        let good = request(addr, &body);
        let extra_frame = format!("{good}ignored");
        // Check framing of extra data without depending on where TCP segments break.
        assert!(envelope(extra_frame.as_bytes()).is_err());
        for bad in [
            good.replace("POST ", "GET "),
            good.replace(CALLBACK_PATH, "/oauth/native/callback?extra"),
            good.replace(&format!("Host: {addr}"), "Host: localhost:1"),
            good.replace(ORIGIN, "null"),
            good.replace(ORIGIN, "https://other.fixture.invalid"),
            good.replace(STATE, CODE),
            good.replace(
                "Content-Length:",
                "Origin: https://other.fixture.invalid\r\nContent-Length:",
            ),
            good.replace(
                "Content-Length:",
                "Transfer-Encoding: chunked\r\nContent-Length:",
            ),
            good.replace(
                "Content-Length:",
                "Cookie: sample=fixture\r\nContent-Length:",
            ),
            good.replace(
                &format!("Content-Length: {}", body.len()),
                "Content-Length: 999",
            ),
        ] {
            let reply = send(addr, bad.as_bytes());
            assert!(reply.starts_with("HTTP/1.1 400 Bad Request\r\n"));
            assert!(!reply.contains(CODE) && !reply.contains(STATE));
        }
        let oversized = good.replacen(
            "Host:",
            &format!("X-Fixture: {}\r\nHost:", "x".repeat(MAX_HEAD)),
            1,
        );
        assert!(envelope(oversized.as_bytes()).is_err());
        let oversize_reply = send(addr, oversized.as_bytes());
        assert!(!oversize_reply.starts_with("HTTP/1.1 200"));
        assert!(send(addr, good.as_bytes()).starts_with("HTTP/1.1 200"));
        assert!(worker.join().unwrap().unwrap().0 == CODE);
    }

    #[test]
    fn stalled_peer_does_not_hold_attempt_and_split_valid_body_works() {
        let pending = Loopback::bind(ORIGIN, STATE, LIMIT).unwrap();
        let addr = pending.addr;
        let worker = thread::spawn(move || pending.wait());
        let mut stalled = connect(addr);
        stalled
            .write_all(b"POST /oauth/native/callback HTTP/1.1\r\n")
            .unwrap();
        let mut browser = connect(addr);
        let body = format!("code={CODE}&state={STATE}");
        let wire = request(addr, &body);
        let split = wire.len() - 40;
        browser.write_all(&wire.as_bytes()[..split]).unwrap();
        thread::sleep(POLL * 3);
        browser.write_all(&wire.as_bytes()[split..]).unwrap();
        browser.shutdown(Shutdown::Write).unwrap();
        let mut response = String::new();
        browser.read_to_string(&mut response).unwrap();
        assert!(response.starts_with("HTTP/1.1 200"));
        assert!(worker.join().unwrap().unwrap().0 == CODE);
    }

    #[test]
    fn cancellation_stops_pending_read_and_port_cannot_accept_late_post() {
        let pending = Loopback::bind(ORIGIN, STATE, LIMIT).unwrap();
        let addr = pending.addr;
        let cancel = pending.cancellation();
        let worker = thread::spawn(move || pending.wait());
        let mut peer = connect(addr);
        peer.write_all(b"POST /oauth/native/callback HTTP/1.1\r\nHost:")
            .unwrap();
        assert!(cancel.cancel());
        assert!(!cancel.cancel());
        assert!(matches!(
            worker.join().unwrap(),
            Err(TransportError::Cancelled)
        ));
        assert!(TcpStream::connect_timeout(&SocketAddr::V4(addr), LIMIT).is_err());
    }

    #[test]
    fn absolute_deadline_and_invalid_pinning_fail_closed() {
        for origin in [
            "http://account.fixture.invalid",
            "https://account.fixture.invalid/",
            "https://account.fixture.invalid:443",
            "https://a@account.fixture.invalid",
            "https://account.fixture.invalid?state=fixture",
        ] {
            assert!(matches!(
                Loopback::bind(origin, STATE, LIMIT),
                Err(TransportError::Config)
            ));
        }
        assert!(matches!(
            Loopback::bind(ORIGIN, "not-a-state", LIMIT),
            Err(TransportError::Config)
        ));
        let pending = Loopback::bind(ORIGIN, STATE, Duration::from_millis(40)).unwrap();
        let cancel = pending.cancellation();
        assert!(matches!(pending.wait(), Err(TransportError::Expired)));
        assert!(!cancel.cancel());
    }
}
