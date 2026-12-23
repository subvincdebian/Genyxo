//! Windows-only opt-in synthetic Account integration. The normal bundle contains no lab IPC.
use crate::native_callback::native_loopback::{Cancel, Loopback};
use crate::native_windows_auth::{Scope, Vault, random, valid_bearer};
use base64::{
    Engine,
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD},
};
use reqwest::{Client, RequestBuilder, Response, StatusCode};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use sha2::{Digest, Sha256};
use std::{
    env,
    fs::File,
    io::Read,
    path::PathBuf,
    process::Command,
    ptr,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tauri::{State, Url, WebviewWindow};
use windows::Win32::Security::Cryptography::{
    CRYPT_ENCODE_OBJECT_FLAGS, CertCreateCertificateContext, CertFreeCertificateContext,
    CryptEncodeObjectEx, X509_ASN_ENCODING, X509_PUBLIC_KEY_INFO,
};

const ORIGIN: &str = "https://127.0.0.1:38443";
const CLIENT_ID: &str = "genyxo-desktop";
const CHAT_PATH: &str = "/chat/stream";
const BROWSER_PATH: &str = "/auth/native/browser/";
const EDGE: &str = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe";
const MAX_REPLY: usize = 8_192;
const MAX_CERT: usize = 32_768;
const ATTEMPT_TTL: Duration = Duration::from_secs(120);
const IO_TTL: Duration = Duration::from_secs(8);
const STALE: &str = "Lab session unavailable";
type Check<T> = Result<T, ()>;

fn comparison(v: &str) -> bool {
    v.len() == 8 && v.bytes().all(|c| c.is_ascii_digit())
}

fn opaque(v: &str) -> bool {
    v.len() == 43
        && v.bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
}

fn browser_target(raw: &str) -> Check<Url> {
    let expected_prefix = format!("{ORIGIN}{BROWSER_PATH}");
    let locator = raw
        .strip_prefix(&expected_prefix)
        .filter(|s| opaque(s))
        .ok_or(())?;
    let expected = format!("{expected_prefix}{locator}");
    let parsed = Url::parse(&expected).map_err(|_| ())?;
    if parsed.as_str() != raw {
        return Err(());
    }
    Ok(parsed)
}

struct QaBrowser {
    profile: PathBuf,
    spki: String,
}

impl QaBrowser {
    fn configured() -> Check<Option<Self>> {
        let profile = env::var_os("GENYXO_DESKTOP_LAB_EDGE_PROFILE");
        let spki = env::var("GENYXO_DESKTOP_LAB_EDGE_SPKI").ok();
        match (profile, spki) {
            (None, None) => Ok(None),
            (Some(profile), Some(spki)) => {
                if spki.len() != 44 || STANDARD.decode(&spki).map_err(|_| ())?.len() != 32 {
                    return Err(());
                }
                let profile = PathBuf::from(profile);
                let temp = env::temp_dir().canonicalize().map_err(|_| ())?;
                let canonical = profile.canonicalize().map_err(|_| ())?;
                if canonical.parent() != Some(temp.as_path())
                    || !canonical.is_dir()
                    || !canonical
                        .file_name()
                        .and_then(|n| n.to_str())
                        .is_some_and(|n| {
                            n.starts_with("genyxo-win-lab-")
                                && n.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
                        })
                    || !profile.is_absolute()
                {
                    return Err(());
                }
                Ok(Some(Self {
                    profile: canonical,
                    spki,
                }))
            }
            _ => Err(()),
        }
    }

    fn open(&self, url: &Url, authenticated_peer: &[u8]) -> Check<()> {
        // This laboratory-only option pins the exact leaf observed on a validated
        // TLS connection. It must never be replaced with broad certificate bypass.
        if leaf_spki(authenticated_peer)? != self.spki {
            return Err(());
        }
        let mut profile = std::ffi::OsString::from("--user-data-dir=");
        profile.push(self.profile.as_os_str());
        Command::new(EDGE)
            .arg(profile)
            .arg("--no-first-run")
            .arg("--no-default-browser-check")
            .arg("--disable-background-networking")
            .arg("--disable-sync")
            .arg(format!(
                "--ignore-certificate-errors-spki-list={}",
                self.spki
            ))
            .arg(url.as_str())
            .spawn()
            .map(|_| ())
            .map_err(|_| ())
    }
}

fn leaf_spki(der: &[u8]) -> Check<String> {
    if der.is_empty() || der.len() > MAX_CERT {
        return Err(());
    }
    // The Windows certificate parser validates the DER before accessing the
    // public key. Re-encode only SubjectPublicKeyInfo from this live context.
    let cert = unsafe { CertCreateCertificateContext(X509_ASN_ENCODING, der) };
    if cert.is_null() {
        return Err(());
    }
    let calculated = (|| unsafe {
        let cert_info = (*cert).pCertInfo.as_ref().ok_or(())?;
        let info = ptr::from_ref(&cert_info.SubjectPublicKeyInfo).cast();
        let mut len = 0;
        CryptEncodeObjectEx(
            X509_ASN_ENCODING,
            X509_PUBLIC_KEY_INFO,
            info,
            CRYPT_ENCODE_OBJECT_FLAGS(0),
            None,
            None,
            &mut len,
        )
        .map_err(|_| ())?;
        if len == 0 || len as usize > MAX_CERT {
            return Err(());
        }
        let mut spki = vec![0u8; len as usize];
        CryptEncodeObjectEx(
            X509_ASN_ENCODING,
            X509_PUBLIC_KEY_INFO,
            info,
            CRYPT_ENCODE_OBJECT_FLAGS(0),
            None,
            Some(spki.as_mut_ptr().cast()),
            &mut len,
        )
        .map_err(|_| ())?;
        if len as usize != spki.len() {
            return Err(());
        }
        Ok(STANDARD.encode(Sha256::digest(spki)))
    })();
    let _ = unsafe { CertFreeCertificateContext(Some(cert)) };
    calculated
}

struct Config {
    client: Client,
    qa: Option<QaBrowser>,
}

impl Config {
    fn from_environment() -> Check<Self> {
        let pathname = env::var_os("GENYXO_DESKTOP_LAB_CA_PEM").ok_or(())?;
        let pathname = PathBuf::from(pathname);
        if !pathname.is_absolute() || !pathname.is_file() {
            return Err(());
        }
        let mut pem = Vec::new();
        File::open(pathname)
            .map_err(|_| ())?
            .take(MAX_CERT as u64 + 1)
            .read_to_end(&mut pem)
            .map_err(|_| ())?;
        if pem.is_empty() || pem.len() > MAX_CERT {
            return Err(());
        }
        let cert = reqwest::Certificate::from_pem(&pem).map_err(|_| ())?;
        let client = Client::builder()
            .https_only(true)
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .retry(reqwest::retry::never())
            .tls_certs_only([cert])
            .tls_info(true)
            .connect_timeout(Duration::from_secs(3))
            .build()
            .map_err(|_| ())?;
        Ok(Self {
            client,
            qa: QaBrowser::configured()?,
        })
    }

    fn open_browser(&self, url: &Url, authenticated_peer: Option<&[u8]>) -> Check<()> {
        if let Some(browser) = &self.qa {
            return browser.open(url, authenticated_peer.ok_or(())?);
        }
        crate::official_web::open_system_browser(url.as_str()).map_err(|_| ())
    }

    fn post(&self, path: &'static str) -> RequestBuilder {
        self.client.post(format!("{ORIGIN}{path}"))
    }

    async fn revoke(&self, token: &str) -> Check<()> {
        let response = self
            .post("/auth/native/revoke")
            .timeout(IO_TTL)
            .bearer_auth(token)
            .send()
            .await
            .map_err(|_| ())?;
        if response.status() == StatusCode::NO_CONTENT {
            Ok(())
        } else {
            Err(())
        }
    }
}

async fn json<T: DeserializeOwned>(mut r: Response, expected: StatusCode) -> Check<T> {
    if r.status() != expected
        || r.content_length().is_some_and(|n| n > MAX_REPLY as u64)
        || !r
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .is_some_and(|value| value.split(';').next() == Some("application/json"))
    {
        return Err(());
    }
    let mut output = Vec::new();
    while let Some(chunk) = r.chunk().await.map_err(|_| ())? {
        if chunk.len() > MAX_REPLY - output.len() {
            return Err(());
        }
        output.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&output).map_err(|_| ())
}

#[derive(Serialize)]
struct BrowserStart<'a> {
    client_id: &'static str,
    redirect_uri: &'a str,
    state: &'a str,
    code_challenge: &'a str,
    code_challenge_method: &'static str,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Started {
    browser_url: String,
    verification_code: String,
}

#[derive(Serialize)]
struct Exchange<'a> {
    grant_type: &'static str,
    client_id: &'static str,
    redirect_uri: &'a str,
    state: &'a str,
    code: &'a str,
    code_verifier: &'a str,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Credential {
    token_type: String,
    access_token: String,
    expires_in: u64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Owner {
    account_id: u64,
    session_id: String,
}

impl Owner {
    fn lab_account(&self) -> bool {
        self.account_id > 0
            && self
                .session_id
                .strip_prefix("lab-native:")
                .is_some_and(|id| {
                    id.len() == 36
                        && id.bytes().enumerate().all(|(index, b)| {
                            if [8, 13, 18, 23].contains(&index) {
                                b == b'-'
                            } else {
                                b.is_ascii_hexdigit()
                            }
                        })
                })
    }
}

#[derive(Clone)]
pub(crate) struct LabLease(Arc<()>);

struct Pending {
    generation: Arc<()>,
    cancel: Option<Cancel>,
    compare: Option<String>,
    until: Instant,
}

struct Active {
    lease: LabLease,
    vault: Vault,
    until: Instant,
}

enum Status {
    SignedOut,
    Pending(Pending),
    Active(Active),
    Unavailable(Option<Vault>),
}

struct Shared {
    config: Option<Config>,
    state: Mutex<Status>,
}

#[derive(Clone)]
pub(crate) struct LabAuth(Arc<Shared>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LabView {
    state: &'static str,
    synthetic: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    verification_code: Option<String>,
}

impl LabView {
    fn state(state: &'static str) -> Self {
        Self {
            state,
            synthetic: true,
            verification_code: None,
        }
    }
}

fn take_pending<'a>(state: &'a mut Status, generation: &Arc<()>) -> Check<&'a mut Pending> {
    match state {
        Status::Pending(p)
            if Arc::ptr_eq(&p.generation, generation) && Instant::now() < p.until =>
        {
            Ok(p)
        }
        _ => Err(()),
    }
}

impl LabAuth {
    pub(crate) fn from_environment() -> Self {
        Self(Arc::new(Shared {
            config: Config::from_environment().ok(),
            state: Mutex::new(Status::SignedOut),
        }))
    }

    fn view(&self) -> LabView {
        if self.0.config.is_none() {
            return LabView::state("disabled");
        }
        let Ok(mut state) = self.0.state.lock() else {
            return LabView::state("unavailable");
        };
        match &*state {
            Status::Pending(p) if Instant::now() >= p.until => {
                if let Some(cancel) = &p.cancel {
                    cancel.cancel();
                }
                *state = Status::SignedOut;
            }
            Status::Active(a) if Instant::now() >= a.until => {
                self.clear_locked(&mut state);
            }
            _ => (),
        }
        match &*state {
            Status::SignedOut => LabView::state("signed-out"),
            Status::Pending(p) => LabView {
                verification_code: p.compare.clone(),
                ..LabView::state("awaiting-browser")
            },
            Status::Active(_) => LabView::state("signed-in"),
            Status::Unavailable(_) => LabView::state("unavailable"),
        }
    }

    fn begin(&self) -> LabView {
        if self.0.config.is_none() {
            return LabView::state("disabled");
        }
        let _ = self.view();
        if let Ok(mut state) = self.0.state.lock()
            && matches!(&*state, Status::SignedOut | Status::Unavailable(None))
        {
            let generation = Arc::new(());
            *state = Status::Pending(Pending {
                generation: generation.clone(),
                cancel: None,
                compare: None,
                until: Instant::now() + ATTEMPT_TTL,
            });
            let task = self.clone();
            tauri::async_runtime::spawn(async move {
                if task.authenticate(&generation).await.is_err()
                    && let Ok(mut s) = task.0.state.lock()
                    && take_pending(&mut s, &generation).is_ok()
                {
                    *s = Status::Unavailable(None);
                }
            });
        }
        self.view()
    }

    async fn authenticate(&self, generation: &Arc<()>) -> Check<()> {
        let config = self.0.config.as_ref().ok_or(())?;
        let state = random()?;
        let verifier = random()?;
        let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
        let receiver = Loopback::bind(ORIGIN, &state, ATTEMPT_TTL).map_err(|_| ())?;
        let callback = receiver.callback_url();
        {
            let mut flow = self.0.state.lock().map_err(|_| ())?;
            take_pending(&mut flow, generation)?.cancel = Some(receiver.cancellation());
        }
        let opened = config
            .post("/auth/native/start")
            .timeout(IO_TTL)
            .json(&BrowserStart {
                client_id: CLIENT_ID,
                redirect_uri: &callback,
                state: &state,
                code_challenge: &challenge,
                code_challenge_method: "S256",
            })
            .send()
            .await
            .map_err(|_| ())?;
        let peer = opened
            .extensions()
            .get::<reqwest::tls::TlsInfo>()
            .and_then(reqwest::tls::TlsInfo::peer_certificate)
            .map(<[u8]>::to_vec);
        let start: Started = json(opened, StatusCode::CREATED).await?;
        let url = browser_target(&start.browser_url)?;
        if !comparison(&start.verification_code) {
            return Err(());
        }
        {
            let mut flow = self.0.state.lock().map_err(|_| ())?;
            let pending = take_pending(&mut flow, generation)?;
            config.open_browser(&url, peer.as_deref())?;
            pending.compare = Some(start.verification_code);
        }

        let code = tauri::async_runtime::spawn_blocking(move || receiver.wait())
            .await
            .map_err(|_| ())?
            .map_err(|_| ())?;
        take_pending(&mut *self.0.state.lock().map_err(|_| ())?, generation)?;
        let result = config
            .post("/auth/native/exchange")
            .timeout(IO_TTL)
            .json(&Exchange {
                grant_type: "authorization_code",
                client_id: CLIENT_ID,
                redirect_uri: &callback,
                state: &state,
                code: code.as_str(),
                code_verifier: &verifier,
            })
            .send()
            .await
            .map_err(|_| ())?;
        let credential: Credential = json(result, StatusCode::OK).await?;
        if !valid_bearer(&credential.access_token) {
            return Err(());
        }
        let ttl = Instant::now().checked_add(Duration::from_secs(credential.expires_in.min(900)));
        let committed = if credential.token_type == "Bearer" && credential.expires_in > 0 {
            if let Some(until) = ttl {
                self.verify_and_commit(config, generation, &credential.access_token, until)
                    .await
            } else {
                Err(())
            }
        } else {
            Err(())
        };
        if committed.is_err() {
            let _ = config.revoke(&credential.access_token).await;
        }
        committed
    }

    async fn verify_and_commit(
        &self,
        config: &Config,
        generation: &Arc<()>,
        token: &str,
        until: Instant,
    ) -> Check<()> {
        let status = config
            .client
            .get(format!("{ORIGIN}/auth/native/session"))
            .timeout(IO_TTL)
            .bearer_auth(token)
            .send()
            .await
            .map_err(|_| ())?;
        let owner: Owner = json(status, StatusCode::OK).await?;
        if !owner.lab_account() || Instant::now() >= until {
            return Err(());
        }
        let mut state = self.0.state.lock().map_err(|_| ())?;
        take_pending(&mut state, generation)?;
        let mut vault = Vault::create(Scope::SyntheticLab)?;
        if vault.save(token).is_err() {
            *state = Status::Unavailable(vault.erase().err().map(|()| vault));
            return Err(());
        }
        *state = Status::Active(Active {
            lease: LabLease(Arc::new(())),
            vault,
            until,
        });
        Ok(())
    }

    fn clear_locked(&self, state: &mut Status) -> Option<String> {
        // Invalidate the generation/lease before reading or deleting credentials.
        match std::mem::replace(state, Status::SignedOut) {
            Status::Pending(p) => {
                if let Some(cancel) = p.cancel {
                    cancel.cancel();
                }
                None
            }
            Status::Active(a) => {
                let token = a.vault.read().ok();
                if a.vault.erase().is_err() {
                    *state = Status::Unavailable(Some(a.vault));
                }
                token
            }
            Status::Unavailable(Some(vault)) => {
                let token = vault.read().ok();
                if vault.erase().is_err() {
                    *state = Status::Unavailable(Some(vault));
                }
                token
            }
            Status::SignedOut | Status::Unavailable(None) => None,
        }
    }

    fn detach(&self) -> Option<String> {
        self.0
            .state
            .lock()
            .ok()
            .and_then(|mut state| self.clear_locked(&mut state))
    }

    async fn logout(&self) -> LabView {
        if let Some(token) = self.detach()
            && let Some(config) = &self.0.config
            && config.revoke(&token).await.is_err()
        {
            return LabView::state("unavailable");
        }
        self.view()
    }

    pub(crate) fn close(&self) {
        if let Some(token) = self.detach() {
            let task = self.clone();
            tauri::async_runtime::spawn(async move {
                if let Some(config) = &task.0.config {
                    let _ = config.revoke(&token).await;
                }
            });
        }
    }

    // Only the dedicated P04 Rust-owned lab stream has access to this capability.
    // Do not expose either the URI or the credential to WebView or command args.
    pub(crate) fn authorized_post(
        &self,
        path: &'static str,
    ) -> Result<(RequestBuilder, LabLease), &'static str> {
        if path != CHAT_PATH {
            return Err(STALE);
        }
        let config = self.0.config.as_ref().ok_or(STALE)?;
        let state = self.0.state.lock().map_err(|_| STALE)?;
        let Status::Active(active) = &*state else {
            return Err(STALE);
        };
        if Instant::now() >= active.until {
            return Err(STALE);
        }
        let token = active.vault.read().map_err(|_| STALE)?;
        Ok((
            config.post(CHAT_PATH).bearer_auth(token),
            active.lease.clone(),
        ))
    }

    pub(crate) fn with_current_lease<T>(
        &self,
        lease: &LabLease,
        action: impl FnOnce() -> Result<T, &'static str>,
    ) -> Result<T, &'static str> {
        let state = self.0.state.lock().map_err(|_| STALE)?;
        match &*state {
            Status::Active(a) if Instant::now() < a.until && Arc::ptr_eq(&a.lease.0, &lease.0) => {
                action()
            }
            _ => Err(STALE),
        }
    }

    pub(crate) fn lease_is_current(&self, lease: &LabLease) -> bool {
        matches!(
            self.0.state.lock().as_deref(),
            Ok(Status::Active(a)) if Instant::now() < a.until && Arc::ptr_eq(&a.lease.0, &lease.0)
        )
    }
}

#[tauri::command]
pub(crate) fn desktop_lab_auth_status(
    window: WebviewWindow,
    lab: State<'_, LabAuth>,
) -> Result<LabView, &'static str> {
    if !crate::lab_main_window(&window) {
        return Err(STALE);
    }
    Ok(lab.view())
}

#[tauri::command]
pub(crate) fn desktop_lab_auth_begin(
    window: WebviewWindow,
    lab: State<'_, LabAuth>,
) -> Result<LabView, &'static str> {
    if !crate::lab_main_window(&window) {
        return Err(STALE);
    }
    Ok(lab.begin())
}

#[tauri::command]
pub(crate) async fn desktop_lab_auth_logout(
    window: WebviewWindow,
    lab: State<'_, LabAuth>,
) -> Result<LabView, &'static str> {
    if !crate::lab_main_window(&window) {
        return Err(STALE);
    }
    Ok(lab.inner().logout().await)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn browser_must_be_exact_lab_origin_and_public_locator() {
        let exact = format!("{ORIGIN}{BROWSER_PATH}{}", "A".repeat(43));
        assert!(browser_target(&exact).is_ok());
        for invalid in [
            format!("{exact}?x=1"),
            format!("{exact}#x"),
            exact.replace("127.0.0.1", "localhost"),
            exact.replace("https", "http"),
            exact.replace("38443", "38444"),
            exact.replace("auth/native/browser/", "other/"),
            format!("{exact}/"),
            format!("{exact}%2f"),
        ] {
            assert!(browser_target(&invalid).is_err());
        }
    }

    #[test]
    fn only_shape_checked_public_data_in_view_and_lab_only_identity() {
        assert!(comparison("01234567"));
        assert!(!comparison("abcd1234"));
        assert!(!comparison("123456789"));
        let signed = serde_json::to_value(LabView::state("signed-in")).unwrap();
        assert_eq!(
            signed,
            serde_json::json!({"state":"signed-in","synthetic":true})
        );
        assert!(
            Owner {
                account_id: 1,
                session_id: "lab-native:0fd0c063-5bcc-4ccd-9604-0f6e00c6c101".into(),
            }
            .lab_account()
        );
        assert!(
            !Owner {
                account_id: 1,
                session_id: "web:0fd0c063-5bcc-4ccd-9604-0f6e00c6c101".into(),
            }
            .lab_account()
        );
    }

    #[test]
    #[ignore = "explicit lab-only write of one random synthetic session vault key; removed in test"]
    fn windows_vault_round_trip() {
        let mut vault = Vault::create(Scope::SyntheticLab).unwrap();
        let fixture = "credential-manager-lab-fixture";
        let saved = vault.save(fixture);
        let observed = vault.read();
        let erased = vault.erase();
        let absent = vault.read().is_err();
        assert!(saved.is_ok());
        assert!(matches!(observed.as_deref(), Ok(value) if value == fixture));
        assert!(erased.is_ok());
        assert!(absent);
    }

    #[test]
    #[ignore = "requires public leaf PEM and expected SPKI from the authorized QA certificate"]
    fn windows_spki_equals_the_qa_pin() {
        let p = env::var_os("GENYXO_DESKTOP_LAB_LEAF_PEM").expect("public lab leaf");
        let expected = env::var("GENYXO_DESKTOP_LAB_EDGE_SPKI").expect("public lab pin");
        let pem = std::fs::read_to_string(p).unwrap();
        let encoded = pem
            .lines()
            .filter(|l| !l.starts_with("-----"))
            .collect::<String>();
        let der = STANDARD.decode(encoded).unwrap();
        assert!(matches!(leaf_spki(&der), Ok(ref pin) if pin == &expected));
    }

    #[test]
    fn exact_generation_and_deadline_do_not_trust_a_late_completion() {
        let actual = Arc::new(());
        let other = Arc::new(());
        let make = |generation, until| {
            Status::Pending(Pending {
                generation,
                until,
                cancel: None,
                compare: None,
            })
        };
        assert!(
            take_pending(
                &mut make(actual.clone(), Instant::now() + ATTEMPT_TTL),
                &other
            )
            .is_err()
        );
        assert!(take_pending(&mut make(actual.clone(), Instant::now()), &actual).is_err());
        assert!(
            take_pending(
                &mut make(actual.clone(), Instant::now() + ATTEMPT_TTL),
                &actual
            )
            .is_ok()
        );
    }
}
