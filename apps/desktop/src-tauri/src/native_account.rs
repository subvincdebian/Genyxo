//! Windows product Account session.
//! No browser cookies, bearer values, or unpinned URLs are exposed to the renderer.
//! The canonical proxy and Account capability must explicitly support this protocol.
use crate::{
    native_callback::native_loopback::{Cancel, Loopback},
    native_windows_auth::{Scope, Vault, random},
    official_web::open_system_browser,
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use reqwest::{Client, Response, StatusCode};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use sha2::{Digest, Sha256};
use std::{
    env,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tauri::{State, WebviewWindow};

#[cfg(not(feature = "native-account-dev"))]
macro_rules! native_api {
    ($path:literal) => {
        concat!("https://genyxo.com/api/auth/native", $path)
    };
}
#[cfg(feature = "native-account-dev")]
macro_rules! native_api {
    ($path:literal) => {
        concat!("http://127.0.0.1:38600/api/auth/native", $path)
    };
}
pub(crate) use native_api;

#[cfg(not(feature = "native-account-dev"))]
pub(crate) const ORIGIN: &str = "https://genyxo.com";
#[cfg(feature = "native-account-dev")]
pub(crate) const ORIGIN: &str = "http://127.0.0.1:38600";
const CLIENT: &str = "genyxo-desktop";
const BROWSER_PREFIX: &str = native_api!("/browser/");
const CAPABILITIES: &str = native_api!("/capabilities");
const START: &str = native_api!("/start");
const EXCHANGE: &str = native_api!("/exchange");
const SESSION: &str = native_api!("/session");
const WAIT: &str = native_api!("/wait");
const REVOKE: &str = native_api!("/revoke");
const WORKSPACE_PROBE: &str = native_api!("/workspace/models-list");
const PROTOCOL: &str = "genyxo-native-account-v1";
const MAX_SCOPED_SECS: u64 = 900;
const MAX_WORKSPACE_SECS: u64 = 30 * 24 * 60 * 60;
const MAX_SAFE_INT: u64 = 9_007_199_254_740_991;
const MAX_AUTH_JSON: usize = 8_192;
const ATTEMPT_TTL: Duration = Duration::from_secs(600);
const WAIT_EVERY: Duration = Duration::from_secs(3);
const HANDOFF_GRACE: Duration = Duration::from_secs(30);
const DISCOVERY_TTL: Duration = Duration::from_secs(30);
const DISCOVERY_RETRY: Duration = Duration::from_secs(2);
const DISCOVERY_TRIES: usize = 2;
const IO_TTL: Duration = Duration::from_secs(8);
const UNAVAILABLE: &str = "Account unavailable";

type Check<T> = Result<T, ()>;

fn base64url_32(value: &str) -> bool {
    value.len() == 43
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
}

fn allowed_browser(raw: &str) -> bool {
    raw.strip_prefix(BROWSER_PREFIX).is_some_and(base64url_32)
}

fn product_token(raw: &str) -> bool {
    raw.strip_prefix("gx-native.").is_some_and(base64url_32)
}

fn verify_comparison(value: &str) -> bool {
    value.len() == 8 && value.bytes().all(|b| b.is_ascii_digit())
}

fn http_client(opted_in: bool) -> Option<Client> {
    if !opted_in {
        return None;
    }
    // No runtime origin or custom certificate override in the product client.
    Client::builder()
        .https_only(!cfg!(feature = "native-account-dev"))
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .connect_timeout(Duration::from_secs(3))
        .timeout(IO_TTL)
        .build()
        .ok()
}

pub(super) async fn json<T: DeserializeOwned>(
    mut response: Response,
    expected: StatusCode,
    limit: usize,
) -> Check<T> {
    if response.status() != expected
        || response.content_length().is_some_and(|n| n > limit as u64)
        || response
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.split(';').next())
            != Some("application/json")
    {
        return Err(());
    }
    let mut value = Vec::new();
    while let Some(bytes) = response.chunk().await.map_err(|_| ())? {
        if bytes.len() > limit - value.len() {
            return Err(());
        }
        value.extend_from_slice(&bytes);
    }
    serde_json::from_slice(&value).map_err(|_| ())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Discovery {
    protocol: String,
}

#[derive(Serialize)]
struct LoginStart<'a> {
    client_id: &'static str,
    redirect_uri: &'a str,
    state: &'a str,
    code_challenge: &'a str,
    code_challenge_method: &'static str,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct BrowserHandoff {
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

#[derive(Clone)]
struct Attempt {
    locator: String,
    state: String,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq)]
#[serde(rename_all = "lowercase")]
enum WaitStatus {
    Pending,
    Declined,
    Closed,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct WaitReply {
    status: WaitStatus,
}

async fn wait_step(client: &Client, attempt: &Attempt, action: &str) -> Check<WaitStatus> {
    let response = client
        .post(WAIT)
        .json(&serde_json::json!({
            "locator": attempt.locator, "state": attempt.state, "action": action,
        }))
        .send()
        .await
        .map_err(|_| ())?;
    let reply: WaitReply = json(response, StatusCode::OK, MAX_AUTH_JSON).await?;
    Ok(reply.status)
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
struct Subject {
    account_id: u64,
    session_id: String,
}

impl Subject {
    fn is_product_account(&self) -> bool {
        (1..=MAX_SAFE_INT).contains(&self.account_id)
            && self.session_id.strip_prefix("native:").is_some_and(|id| {
                id.len() == 64
                    && id
                        .bytes()
                        .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
            })
    }
}

enum ProbeError {
    Unauthorized,
    Unavailable,
}

async fn probe(client: &Client, token: &str) -> Result<bool, ProbeError> {
    if !product_token(token) {
        return Err(ProbeError::Unauthorized);
    }
    let response = client
        .get(SESSION)
        .bearer_auth(token)
        .send()
        .await
        .map_err(|_| ProbeError::Unavailable)?;
    if response.status() == StatusCode::UNAUTHORIZED {
        return Err(ProbeError::Unauthorized);
    }
    let subject: Subject = json(response, StatusCode::OK, MAX_AUTH_JSON)
        .await
        .map_err(|_| ProbeError::Unavailable)?;
    if !subject.is_product_account() {
        return Err(ProbeError::Unauthorized);
    }
    let response = client
        .post(WORKSPACE_PROBE)
        .bearer_auth(token)
        .json(&serde_json::json!({}))
        .send()
        .await
        .map_err(|_| ProbeError::Unavailable)?;
    match response.status() {
        StatusCode::OK => Ok(true),
        StatusCode::FORBIDDEN | StatusCode::NOT_FOUND => Ok(false),
        StatusCode::UNAUTHORIZED => Err(ProbeError::Unauthorized),
        _ => Err(ProbeError::Unavailable),
    }
}

#[derive(Clone)]
pub(super) struct AccountReadLease(Arc<()>);

struct Pending {
    id: Arc<()>,
    timeout: Instant,
    cancellation: Option<Cancel>,
    verification: Option<String>,
    attempt: Option<Attempt>,
}

struct Active {
    id: Arc<()>,
    timeout: Instant,
    vault: Vault,
    workspace: bool,
}

enum Session {
    SignedOut,
    Awaiting(Pending),
    Active(Active),
    Offline(Vault),
    Unavailable(Option<Vault>),
}

fn matching<'a>(state: &'a mut Session, id: &Arc<()>) -> Check<&'a mut Pending> {
    match state {
        Session::Awaiting(p) if Arc::ptr_eq(&p.id, id) && Instant::now() < p.timeout => Ok(p),
        _ => Err(()),
    }
}

struct Shared {
    client: Option<Client>,
    state: Mutex<Session>,
    notice: Mutex<Option<&'static str>>,
    discovery: tokio::sync::Mutex<Option<(Instant, bool)>>,
}

async fn offers_sign_in(client: Client) -> bool {
    match client.get(CAPABILITIES).send().await {
        Ok(response) => json::<Discovery>(response, StatusCode::OK, MAX_AUTH_JSON)
            .await
            .is_ok_and(|value| value.protocol == PROTOCOL),
        Err(_) => false,
    }
}

async fn discover<F: Future<Output = bool>>(
    cache: &tokio::sync::Mutex<Option<(Instant, bool)>>,
    check: impl Fn() -> F,
) -> bool {
    let mut cached = cache.lock().await;
    if let Some((expires, value)) = *cached
        && Instant::now() < expires
    {
        return value;
    }
    let mut found = false;
    for _ in 0..DISCOVERY_TRIES {
        found = check().await;
        if found {
            break;
        }
    }
    let lifetime = if found {
        DISCOVERY_TTL
    } else {
        DISCOVERY_RETRY
    };
    *cached = Some((Instant::now() + lifetime, found));
    found
}

#[derive(Clone)]
pub(crate) struct Account(Arc<Shared>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AccountView {
    state: &'static str,
    can_sign_in: bool,
    workspace: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    verification_code: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    notice: Option<&'static str>,
}

impl AccountView {
    fn state(state: &'static str) -> Self {
        Self {
            state,
            can_sign_in: false,
            workspace: false,
            verification_code: None,
            notice: None,
        }
    }
}

impl Account {
    fn new(enabled: bool) -> Self {
        Self(Arc::new(Shared {
            client: http_client(enabled),
            state: Mutex::new(Session::SignedOut),
            notice: Mutex::new(None),
            discovery: tokio::sync::Mutex::new(None),
        }))
    }

    pub(crate) fn from_environment() -> Self {
        Self::new(env::var("GENYXO_DESKTOP_ENABLE_NATIVE_ACCOUNT").as_deref() != Ok("0"))
    }

    async fn discovered(&self) -> bool {
        let Some(client) = &self.0.client else {
            return false;
        };
        discover(&self.0.discovery, || offers_sign_in(client.clone())).await
    }

    fn note(&self, notice: Option<&'static str>) {
        if let Ok(mut current) = self.0.notice.lock() {
            *current = notice;
        }
    }

    fn noted(&self) -> Option<&'static str> {
        self.0.notice.lock().ok().and_then(|notice| *notice)
    }

    fn view(&self, capability: bool) -> AccountView {
        let Ok(mut state) = self.0.state.lock() else {
            return AccountView::state("unavailable");
        };
        match &*state {
            Session::Awaiting(p) if Instant::now() >= p.timeout => {
                if let Some(cancel) = &p.cancellation {
                    cancel.cancel();
                }
                *state = Session::SignedOut;
                self.note(Some("expired"));
            }
            Session::Active(a) if Instant::now() >= a.timeout => {
                Self::detach_locked(&mut state);
            }
            _ => (),
        }
        match &*state {
            Session::SignedOut if capability => AccountView {
                can_sign_in: true,
                notice: self.noted(),
                ..AccountView::state("signed-out")
            },
            Session::Awaiting(p) => AccountView {
                verification_code: p.verification.clone(),
                ..AccountView::state("awaiting-browser")
            },
            Session::Active(a) => AccountView {
                workspace: a.workspace,
                ..AccountView::state("signed-in")
            },
            Session::Offline(_) => AccountView::state("offline"),
            Session::Unavailable(None) => AccountView {
                can_sign_in: capability,
                notice: self.noted(),
                ..AccountView::state("unavailable")
            },
            _ => AccountView::state("unavailable"),
        }
    }

    pub(crate) async fn status(&self) -> AccountView {
        self.restore().await;
        self.view(self.discovered().await)
    }

    async fn restore(&self) {
        let Some(client) = &self.0.client else {
            return;
        };
        let resting = |state: &Session| matches!(state, Session::SignedOut | Session::Offline(_));
        if !self.0.state.lock().is_ok_and(|state| resting(&state)) {
            return;
        }
        let Ok(token) = Vault::remembered().read() else {
            return;
        };
        let checked = probe(client, &token).await;
        let Ok(mut state) = self.0.state.lock() else {
            return;
        };
        let vault = Vault::remembered();
        if !resting(&state) || vault.read().as_ref() != Ok(&token) {
            return;
        }
        *state = match checked {
            Ok(true) => Session::Active(Active {
                id: Arc::new(()),
                timeout: Instant::now() + Duration::from_secs(MAX_WORKSPACE_SECS),
                vault,
                workspace: true,
            }),
            Ok(false) | Err(ProbeError::Unauthorized) => match vault.erase() {
                Ok(()) => Session::SignedOut,
                Err(()) => Session::Unavailable(Some(vault)),
            },
            Err(ProbeError::Unavailable) => Session::Offline(vault),
        };
    }

    async fn begin(&self, window: Option<WebviewWindow>) -> AccountView {
        if !self.discovered().await {
            return self.view(false);
        }
        let _ = self.view(true);
        if let Ok(mut state) = self.0.state.lock()
            && matches!(&*state, Session::SignedOut | Session::Unavailable(None))
        {
            let id = Arc::new(());
            *state = Session::Awaiting(Pending {
                id: id.clone(),
                timeout: Instant::now() + ATTEMPT_TTL,
                cancellation: None,
                verification: None,
                attempt: None,
            });
            self.note(None);
            let task = self.clone();
            tauri::async_runtime::spawn(async move {
                if task.authenticate(&id).await.is_err() {
                    task.finish(&id, Session::Unavailable(None), "failed");
                } else if let Some(window) = window {
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                }
            });
        }
        self.view(true)
    }

    fn finish(&self, id: &Arc<()>, next: Session, notice: &'static str) {
        if let Ok(mut state) = self.0.state.lock()
            && let Ok(pending) = matching(&mut state, id)
        {
            if let Some(cancel) = &pending.cancellation {
                cancel.cancel();
            }
            *state = next;
            self.note(Some(notice));
        }
    }

    fn cancel(&self) -> Option<Attempt> {
        let mut state = self.0.state.lock().ok()?;
        let Session::Awaiting(pending) = &mut *state else {
            return None;
        };
        let attempt = pending.attempt.take();
        Self::detach_locked(&mut state);
        attempt
    }

    fn withdraw(&self) -> Option<tauri::async_runtime::JoinHandle<()>> {
        let attempt = self.cancel()?;
        let client = self.0.client.clone()?;
        Some(tauri::async_runtime::spawn(async move {
            let _ = wait_step(&client, &attempt, "cancel").await;
        }))
    }

    async fn follow(self, client: Client, id: Arc<()>, attempt: Attempt) {
        loop {
            match wait_step(&client, &attempt, "wait").await {
                Ok(WaitStatus::Declined) => {
                    self.finish(&id, Session::SignedOut, "declined");
                    return;
                }
                Ok(WaitStatus::Closed) => {
                    tokio::time::sleep(HANDOFF_GRACE).await;
                    self.finish(&id, Session::SignedOut, "expired");
                    return;
                }
                Ok(WaitStatus::Pending) | Err(()) => tokio::time::sleep(WAIT_EVERY).await,
            }
            let waiting = self
                .0
                .state
                .lock()
                .is_ok_and(|mut state| matching(&mut state, &id).is_ok());
            if !waiting {
                return;
            }
        }
    }

    async fn authenticate(&self, id: &Arc<()>) -> Check<()> {
        let client = self.0.client.as_ref().ok_or(())?;
        let state = random()?;
        let verifier = random()?;
        let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
        let listener = Loopback::bind(ORIGIN, &state, ATTEMPT_TTL).map_err(|_| ())?;
        let redirect_uri = listener.callback_url();
        {
            let mut session = self.0.state.lock().map_err(|_| ())?;
            matching(&mut session, id)?.cancellation = Some(listener.cancellation());
        }

        let response = client
            .post(START)
            .json(&LoginStart {
                client_id: CLIENT,
                redirect_uri: &redirect_uri,
                state: &state,
                code_challenge: &challenge,
                code_challenge_method: "S256",
            })
            .send()
            .await
            .map_err(|_| ())?;
        let handoff: BrowserHandoff = json(response, StatusCode::CREATED, MAX_AUTH_JSON).await?;
        if !allowed_browser(&handoff.browser_url) || !verify_comparison(&handoff.verification_code)
        {
            return Err(());
        }
        {
            let mut session = self.0.state.lock().map_err(|_| ())?;
            let pending = matching(&mut session, id)?;
            open_system_browser(&handoff.browser_url).map_err(|_| ())?;
            pending.verification = Some(handoff.verification_code);
            let attempt = Attempt {
                locator: handoff.browser_url[BROWSER_PREFIX.len()..].to_owned(),
                state: state.clone(),
            };
            pending.attempt = Some(attempt.clone());
            tauri::async_runtime::spawn(self.clone().follow(client.clone(), id.clone(), attempt));
        }

        let code = tauri::async_runtime::spawn_blocking(move || listener.wait())
            .await
            .map_err(|_| ())?
            .map_err(|_| ())?;
        // Never exchange a callback that completed after logout, cancel, or replacement.
        matching(&mut *self.0.state.lock().map_err(|_| ())?, id)?;
        let response = client
            .post(EXCHANGE)
            .json(&Exchange {
                grant_type: "authorization_code",
                client_id: CLIENT,
                redirect_uri: &redirect_uri,
                state: &state,
                code: code.as_str(),
                code_verifier: &verifier,
            })
            .send()
            .await
            .map_err(|_| ())?;
        let credential: Credential = json(response, StatusCode::OK, MAX_AUTH_JSON).await?;
        if !product_token(&credential.access_token) {
            // A lab session or web JWT never enters product storage or APIs.
            return Err(());
        }
        let committed = if credential.token_type == "Bearer"
            && (1..=MAX_WORKSPACE_SECS).contains(&credential.expires_in)
        {
            self.verify_commit(
                client,
                id,
                &credential.access_token,
                Duration::from_secs(credential.expires_in),
            )
            .await
        } else {
            Err(())
        };
        if committed.is_err() {
            let _ = revoke(client, &credential.access_token).await;
        }
        committed
    }

    async fn verify_commit(
        &self,
        client: &Client,
        id: &Arc<()>,
        token: &str,
        lifetime: Duration,
    ) -> Check<()> {
        let timeout = Instant::now() + lifetime;
        let workspace = probe(client, token).await.map_err(|_| ())?;
        if !workspace && lifetime > Duration::from_secs(MAX_SCOPED_SECS) {
            return Err(());
        }
        let mut state = self.0.state.lock().map_err(|_| ())?;
        matching(&mut state, id)?;
        if Instant::now() >= timeout {
            return Err(());
        }
        let mut vault = if workspace {
            Vault::remembered()
        } else {
            Vault::create(Scope::Account)?
        };
        if vault.save(token).is_err() {
            *state = Session::Unavailable(vault.erase().err().map(|()| vault));
            return Err(());
        }
        *state = Session::Active(Active {
            id: id.clone(),
            timeout,
            vault,
            workspace,
        });
        Ok(())
    }

    fn detach_locked(state: &mut Session) -> Option<String> {
        // Invalidate access and pending generation before any storage/network operation.
        match std::mem::replace(state, Session::SignedOut) {
            Session::Awaiting(p) => {
                if let Some(cancel) = p.cancellation {
                    cancel.cancel();
                }
                None
            }
            Session::Active(a) => Self::detach_vault(state, a.vault),
            Session::Offline(vault) | Session::Unavailable(Some(vault)) => {
                Self::detach_vault(state, vault)
            }
            Session::SignedOut | Session::Unavailable(None) => None,
        }
    }

    fn detach_vault(state: &mut Session, vault: Vault) -> Option<String> {
        let read = vault.read().ok();
        if vault.erase().is_err() {
            *state = Session::Unavailable(Some(vault));
        }
        read.filter(|token| product_token(token))
    }

    fn detach(&self) -> Option<String> {
        self.0
            .state
            .lock()
            .ok()
            .and_then(|mut state| Self::detach_locked(&mut state))
    }

    async fn logout(&self) -> AccountView {
        if let Some(token) = self.detach()
            && let Some(client) = &self.0.client
            && revoke(client, &token).await.is_err()
        {
            return AccountView::state("unavailable");
        }
        self.status().await
    }

    pub(crate) fn close(&self) {
        if let Some(sent) = self.withdraw() {
            let _ = tauri::async_runtime::block_on(async {
                tokio::time::timeout(Duration::from_secs(1), sent).await
            });
            return;
        }
        if self.0.state.lock().is_ok_and(|state| {
            matches!(&*state, Session::Offline(_))
                || matches!(&*state, Session::Active(active) if active.workspace)
        }) {
            return;
        }
        if let Some(token) = self.detach() {
            let task = self.clone();
            tauri::async_runtime::spawn(async move {
                if let Some(client) = &task.0.client {
                    let _ = revoke(client, &token).await;
                }
            });
        }
    }

    /// Scoped data reads obtain a fresh native session lease; WebView never
    /// receives the underlying bearer or chooses an origin.
    pub(super) fn reader(&self) -> Result<(&Client, AccountReadLease, String), &'static str> {
        let client = self.0.client.as_ref().ok_or(UNAVAILABLE)?;
        let state = self.0.state.lock().map_err(|_| UNAVAILABLE)?;
        let Session::Active(active) = &*state else {
            return Err(UNAVAILABLE);
        };
        if Instant::now() >= active.timeout {
            return Err(UNAVAILABLE);
        }
        let token = active.vault.read().map_err(|_| UNAVAILABLE)?;
        if !product_token(&token) {
            return Err(UNAVAILABLE);
        }
        Ok((client, AccountReadLease(active.id.clone()), token))
    }

    pub(super) fn current_read(
        &self,
        lease: &AccountReadLease,
        unauthorized: bool,
    ) -> Result<(), &'static str> {
        let mut state = self.0.state.lock().map_err(|_| UNAVAILABLE)?;
        if !matches!(&*state, Session::Active(active) if Arc::ptr_eq(&active.id, &lease.0) && Instant::now() < active.timeout)
        {
            return Err(UNAVAILABLE);
        }
        if unauthorized {
            Self::detach_locked(&mut state);
            return Err(UNAVAILABLE);
        }
        Ok(())
    }
}

async fn revoke(client: &Client, token: &str) -> Check<()> {
    if !product_token(token) {
        return Err(());
    }
    let result = client
        .post(REVOKE)
        .bearer_auth(token)
        .send()
        .await
        .map_err(|_| ())?;
    if result.status() == StatusCode::NO_CONTENT {
        Ok(())
    } else {
        Err(())
    }
}

#[tauri::command]
pub(crate) async fn desktop_account_status(
    window: WebviewWindow,
    account: State<'_, Account>,
) -> Result<AccountView, &'static str> {
    if !crate::packaged_workspace_window(&window) {
        return Err(UNAVAILABLE);
    }
    Ok(account.status().await)
}

#[tauri::command]
pub(crate) async fn desktop_account_begin(
    window: WebviewWindow,
    account: State<'_, Account>,
) -> Result<AccountView, &'static str> {
    if !crate::packaged_workspace_window(&window) {
        return Err(UNAVAILABLE);
    }
    Ok(account.begin(Some(window)).await)
}

#[tauri::command]
pub(crate) async fn desktop_account_cancel(
    window: WebviewWindow,
    account: State<'_, Account>,
) -> Result<AccountView, &'static str> {
    if !crate::packaged_workspace_window(&window) {
        return Err(UNAVAILABLE);
    }
    let _ = account.withdraw();
    Ok(account.status().await)
}

#[tauri::command]
pub(crate) async fn desktop_account_logout(
    window: WebviewWindow,
    account: State<'_, Account>,
) -> Result<AccountView, &'static str> {
    if !crate::packaged_workspace_window(&window) {
        return Err(UNAVAILABLE);
    }
    Ok(account.logout().await)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn exact_browser_locator_and_session_tokens_reject_lab_and_untrusted_origins() {
        let locator = "A".repeat(43);
        let exact = format!("{BROWSER_PREFIX}{locator}");
        assert!(allowed_browser(&exact));
        for candidate in [
            exact.replace("genyxo.com", "127.0.0.1:38443"),
            exact.replace("genyxo.com", "www.genyxo.com"),
            exact.replace("https", "http"),
            exact.replace("/api/auth/native", "/auth/native"),
            format!("{exact}?next=1"),
            format!("{exact}#other"),
            format!("{exact}/"),
        ] {
            assert!(!allowed_browser(&candidate));
        }
        assert!(product_token(&format!("gx-native.{locator}")));
        assert!(!product_token(&format!("gx-lab-native.{locator}")));
        assert!(!product_token(&format!("header.{locator}.signature")));
        assert!(
            Subject {
                account_id: 1,
                session_id: format!("native:{}", "e".repeat(64))
            }
            .is_product_account()
        );
        assert!(
            !Subject {
                account_id: 1,
                session_id: format!("lab-native:{}", "e".repeat(64))
            }
            .is_product_account()
        );
    }

    #[test]
    fn account_metadata_is_read_only_and_disabled_for_regular_runs() {
        let account = Account::new(false);
        assert!(account.0.client.is_none());
        assert_eq!(
            serde_json::to_value(account.view(false)).unwrap(),
            json!({
                "state": "unavailable", "canSignIn": false, "workspace": false,
            })
        );
    }

    #[test]
    fn one_slow_answer_does_not_block_sign_in() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        tauri::async_runtime::block_on(async {
            let calls = AtomicUsize::new(0);
            let cache = tokio::sync::Mutex::new(None);
            let second_works = || std::future::ready(calls.fetch_add(1, Ordering::SeqCst) == 1);
            let (first, waiting) = tokio::join!(
                discover(&cache, &second_works),
                discover(&cache, &second_works)
            );
            assert!(first && waiting);
            assert_eq!(calls.load(Ordering::SeqCst), 2);

            let cache = tokio::sync::Mutex::new(None);
            assert!(!discover(&cache, || std::future::ready(false)).await);
            let (expires, found) = cache.lock().await.unwrap();
            assert!(!found && expires <= Instant::now() + DISCOVERY_RETRY);
        });
    }

    #[test]
    fn stale_attempt_cannot_transition_even_when_replaced_before_expiry() {
        let old = Arc::new(());
        let next = Arc::new(());
        let mut current = Session::Awaiting(Pending {
            id: next.clone(),
            timeout: Instant::now() + ATTEMPT_TTL,
            cancellation: None,
            verification: None,
            attempt: None,
        });
        assert!(matching(&mut current, &old).is_err());
        assert!(matching(&mut current, &next).is_ok());
        Account::detach_locked(&mut current);
        assert!(matching(&mut current, &next).is_err());
    }

    #[test]
    fn a_refusal_in_the_browser_ends_only_its_own_attempt() {
        let account = Account::new(false);
        let id = Arc::new(());
        let awaiting = || {
            Session::Awaiting(Pending {
                id: id.clone(),
                timeout: Instant::now() + ATTEMPT_TTL,
                cancellation: None,
                verification: None,
                attempt: Some(Attempt {
                    locator: "a".into(),
                    state: "b".into(),
                }),
            })
        };
        *account.0.state.lock().unwrap() = awaiting();
        account.finish(&Arc::new(()), Session::SignedOut, "declined");
        assert_eq!(account.view(true).state, "awaiting-browser");
        account.finish(&id, Session::SignedOut, "declined");
        let view = account.view(true);
        assert_eq!((view.state, view.notice), ("signed-out", Some("declined")));
        assert!(view.can_sign_in);

        *account.0.state.lock().unwrap() = awaiting();
        assert!(account.cancel().is_some());
        assert!(account.cancel().is_none());
        assert_eq!(account.view(true).state, "signed-out");
    }

    #[test]
    fn waiting_replies_are_strict() {
        let read = |raw: &str| serde_json::from_str::<WaitReply>(raw).map(|reply| reply.status);
        assert_eq!(
            read(r#"{"status":"declined"}"#).unwrap(),
            WaitStatus::Declined
        );
        assert_eq!(
            read(r#"{"status":"pending"}"#).unwrap(),
            WaitStatus::Pending
        );
        assert_eq!(read(r#"{"status":"closed"}"#).unwrap(), WaitStatus::Closed);
        assert!(read(r#"{"status":"approved"}"#).is_err());
        assert!(read(r#"{"status":"closed","code":"x"}"#).is_err());
    }
}
