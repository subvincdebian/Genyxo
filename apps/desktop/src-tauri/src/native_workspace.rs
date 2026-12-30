use crate::{
    native_account::{Account, AccountReadLease, ORIGIN, native_api},
    official_web::open_system_browser,
};
use base64::{Engine, engine::general_purpose::STANDARD};
use reqwest::{Response, StatusCode, header};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{Emitter, EventTarget, State, Url, WebviewWindow};
use tokio::sync::watch;

pub(crate) const EVENT: &str = "desktop:workspace-chat";
const BASE: &str = native_api!("/workspace/");
const PUBLIC_ORIGIN: &str = "https://genyxo.com";
const MEDIA: &str = "/api/chat/media/";
const OPERATIONS: [&str; 98] = [
    "models-list",
    "keys-list",
    "keys-save",
    "keys-refresh",
    "keys-delete",
    "conversations-list",
    "conversations-messages",
    "conversations-update",
    "conversations-compact",
    "conversations-mark",
    "conversations-fork",
    "conversations-share",
    "conversations-delete",
    "remote-open",
    "remote-sync",
    "remote-close",
    "projects-list",
    "projects-save",
    "projects-delete",
    "library-list",
    "library-get",
    "library-create",
    "library-update",
    "library-delete",
    "artifacts-get",
    "artifacts-save",
    "artifacts-versions",
    "artifacts-version",
    "artifacts-export",
    "artifacts-image",
    "artifacts-delete",
    "pins-list",
    "pins-save",
    "scheduled-list",
    "scheduled-save",
    "scheduled-run",
    "scheduled-delete",
    "scheduled-runs",
    "trash-list",
    "trash-restore",
    "plugins-list",
    "plugins-enable",
    "plugins-disconnect",
    "plugins-token",
    "plugins-settings",
    "connections-list",
    "connections-save",
    "connections-delete",
    "skills-list",
    "skills-save",
    "skills-delete",
    "skills-installed",
    "skills-catalog",
    "skills-detail",
    "skills-install",
    "skills-enable",
    "skills-remove",
    "preferences-get",
    "preferences-save",
    "memory-list",
    "memory-save",
    "memory-delete",
    "text-help",
    "meeting-part",
    "meeting-summary",
    "handoff-get",
    "handoff-open",
    "handoff-save",
    "handoff-files",
    "handoff-clear",
    "voice-transcribe",
    "voice-speak",
    "chat-stop",
    "interactions-get",
    "interactions-save",
    "notifications-list",
    "account-overview",
    "account-avatar",
    "avatar-save",
    "name-save",
    "account-sessions",
    "session-revoke",
    "sessions-revoke",
    "account-history",
    "account-transactions",
    "account-purchases",
    "account-receipt",
    "account-referrals",
    "account-shares",
    "account-files",
    "account-ratings",
    "account-usage",
    "account-export",
    "account-deletion",
    "account-proof",
    "plugin-action",
    "media-link",
    "session-rename",
];
const PET_OPERATIONS: [&str; 6] = [
    "models-list",
    "scheduled-list",
    "notifications-list",
    "interactions-get",
    "voice-transcribe",
    "voice-speak",
];
const QUICK_OPERATIONS: [&str; 3] = ["interactions-get", "voice-transcribe", "text-help"];
const MAX_REQUEST: usize = 2_000_000;
const MAX_REPLY: usize = 8 * 1024 * 1024;
const MAX_MEDIA: usize = 12 * 1024 * 1024;
const MAX_FRAME: usize = 1024 * 1024;
const MAX_WIRE: usize = 32 * 1024 * 1024;
const MAX_MESSAGE: usize = 2_000;
const MAX_FILES: usize = 20;
const MAX_RUNS: usize = 4;
const ARTIFACT_KINDS: [&str; 8] = [
    "doc", "slides", "sheet", "chart", "data", "board", "design", "model",
];
const JS_INT: u64 = 9_007_199_254_740_991;
const CALL: Duration = Duration::from_secs(30);
const SLOW_CALL: Duration = Duration::from_secs(90);
const TOTAL: Duration = Duration::from_secs(15 * 60);
const IDLE: Duration = Duration::from_secs(180);
const RECHECK: Duration = Duration::from_millis(500);
const STOP_GRACE: Duration = Duration::from_secs(4);

pub(crate) fn canonical_uuid(id: &str) -> bool {
    id.len() == 36
        && id.bytes().enumerate().all(|(i, b)| {
            if [8, 13, 18, 23].contains(&i) {
                b == b'-'
            } else {
                b.is_ascii_digit() || (b'a'..=b'f').contains(&b)
            }
        })
}

#[derive(Debug, Serialize)]
pub(crate) struct Failure {
    code: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    message: Option<String>,
}

impl Failure {
    fn code(code: &'static str) -> Self {
        Self {
            code,
            message: None,
        }
    }
}

pub(crate) type Reply<T> = Result<T, Failure>;

fn failure_code(status: StatusCode) -> &'static str {
    match status.as_u16() {
        400 | 422 => "invalid",
        401 => "signed-out",
        402 => "credits",
        403 => "forbidden",
        404 => "missing",
        409 => "conflict",
        413 => "too-large",
        429 => "busy",
        _ => "server",
    }
}

fn unknown_operation(status: StatusCode, problem: &Value) -> bool {
    status == StatusCode::NOT_FOUND
        && ["detail", "message"]
            .iter()
            .any(|key| problem[key] == "native_workspace_not_found")
}

fn readable(value: &Value) -> Option<String> {
    let text = value.get("detail").or_else(|| value.get("message"))?;
    let text = text.as_str()?.trim();
    let clean: String = text.chars().filter(|c| !c.is_control()).take(300).collect();
    (!clean.is_empty() && clean.contains(' ')).then_some(clean)
}

async fn bytes(mut response: Response, limit: usize) -> Reply<Vec<u8>> {
    if response.content_length().is_some_and(|n| n > limit as u64) {
        return Err(Failure::code("too-large"));
    }
    let mut value = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| Failure::code("offline"))?
    {
        if chunk.len() > limit - value.len() {
            return Err(Failure::code("too-large"));
        }
        value.extend_from_slice(&chunk);
    }
    Ok(value)
}

async fn refusal(account: &Account, lease: &AccountReadLease, response: Response) -> Failure {
    let status = response.status();
    let _ = account.current_read(lease, status == StatusCode::UNAUTHORIZED);
    let problem = bytes(response, 65_536)
        .await
        .ok()
        .and_then(|body| serde_json::from_slice::<Value>(&body).ok())
        .unwrap_or_default();
    Failure {
        code: if unknown_operation(status, &problem) {
            "outdated"
        } else {
            failure_code(status)
        },
        message: readable(&problem),
    }
}

pub(crate) async fn call(account: &Account, operation: &str, input: &Value) -> Reply<Value> {
    if !OPERATIONS.contains(&operation) || !input.is_object() {
        return Err(Failure::code("invalid"));
    }
    let body = serde_json::to_vec(input).map_err(|_| Failure::code("invalid"))?;
    if body.len() > MAX_REQUEST {
        return Err(Failure::code("too-large"));
    }
    let (client, lease, token) = account.reader().map_err(|_| Failure::code("signed-out"))?;
    let response = client
        .post(format!("{BASE}{operation}"))
        .timeout(
            if matches!(
                operation,
                "text-help"
                    | "meeting-part"
                    | "meeting-summary"
                    | "voice-transcribe"
                    | "voice-speak"
                    | "scheduled-run"
                    | "conversations-compact"
                    | "conversations-fork"
            ) {
                SLOW_CALL
            } else {
                CALL
            },
        )
        .bearer_auth(token)
        .header(header::CONTENT_TYPE, "application/json")
        .body(body)
        .send()
        .await
        .map_err(|_| Failure::code("offline"))?;
    if response.status() != StatusCode::OK {
        return Err(refusal(account, &lease, response).await);
    }
    let body = bytes(response, MAX_REPLY).await?;
    account
        .current_read(&lease, false)
        .map_err(|_| Failure::code("signed-out"))?;
    let mut value: Value = serde_json::from_slice(&body).map_err(|_| Failure::code("server"))?;
    value
        .get_mut("data")
        .map(Value::take)
        .ok_or_else(|| Failure::code("server"))
}

#[tauri::command]
pub(crate) async fn desktop_workspace_call(
    window: WebviewWindow,
    account: State<'_, Account>,
    operation: String,
    input: Value,
) -> Reply<Value> {
    let quick = crate::quick_window::quick_page(&window);
    if !quick && !crate::pet_window::companion_window(&window)
        || quick && !QUICK_OPERATIONS.contains(&operation.as_str())
    {
        return Err(Failure::code("forbidden"));
    }
    if crate::pet_window::pet_page(&window) && !PET_OPERATIONS.contains(&operation.as_str()) {
        return Err(Failure::code("forbidden"));
    }
    call(&account, &operation, &input).await
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct TurnFile {
    name: String,
    mime_type: String,
    data: String,
    size: u64,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Turn {
    message: String,
    model: String,
    client_request_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    conversation_id: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    project_id: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    preset_id: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    mode: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    artifact_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    artifact_kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    route_preference: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    files: Vec<TurnFile>,
}

fn model_id(id: &str) -> bool {
    id.len() <= 120
        && id.as_bytes().first().is_some_and(u8::is_ascii_alphanumeric)
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._:/-".contains(&b))
}

impl Turn {
    fn valid(&self) -> bool {
        let id = |value: Option<u64>| value.is_none_or(|v| (1..=JS_INT).contains(&v));
        canonical_uuid(&self.client_request_id)
            && model_id(&self.model)
            && self.message.encode_utf16().count() <= MAX_MESSAGE
            && (!self.message.trim().is_empty() || !self.files.is_empty())
            && !self.message.contains('\0')
            && id(self.conversation_id)
            && id(self.project_id)
            && self.preset_id.is_none_or(|preset| {
                preset != 0 && preset.unsigned_abs() <= JS_INT && self.conversation_id.is_none()
            })
            && self
                .mode
                .as_deref()
                .is_none_or(|mode| matches!(mode, "search" | "research" | "agent"))
            && self.artifact_id.as_deref().is_none_or(canonical_uuid)
            && self
                .artifact_kind
                .as_deref()
                .is_none_or(|kind| ARTIFACT_KINDS.contains(&kind))
            && self
                .route_preference
                .as_deref()
                .is_none_or(|route| matches!(route, "economy" | "balanced" | "quality"))
            && self.files.len() <= MAX_FILES
            && self.files.iter().all(|file| {
                !file.name.is_empty()
                    && file.name.chars().count() <= 255
                    && !file.name.chars().any(char::is_control)
                    && !file.mime_type.is_empty()
                    && file.mime_type.len() <= 100
            })
    }
}

#[derive(Default)]
struct Sse {
    line: Vec<u8>,
    frame: Vec<u8>,
    wire: usize,
    ended: bool,
}

impl Sse {
    fn push(&mut self, chunk: &[u8], mut deliver: impl FnMut(Value)) -> Result<(), ()> {
        self.wire += chunk.len();
        if self.wire > MAX_WIRE {
            return Err(());
        }
        for &byte in chunk {
            if self.ended {
                return Ok(());
            }
            if byte != b'\n' {
                if self.line.len() == MAX_FRAME {
                    return Err(());
                }
                self.line.push(byte);
                continue;
            }
            if self.line.last() == Some(&b'\r') {
                self.line.pop();
            }
            if self.line.is_empty() {
                if !self.frame.is_empty() {
                    let value: Value = serde_json::from_slice(&self.frame).map_err(|_| ())?;
                    self.frame.clear();
                    let fields = value.as_object().ok_or(())?;
                    self.ended = fields.contains_key("error")
                        || fields.get("status").and_then(Value::as_str) == Some("done");
                    deliver(value);
                }
            } else if let Some(rest) = self.line.strip_prefix(b"data:") {
                let data = rest.strip_prefix(b" ").unwrap_or(rest);
                if data.len() + 1 > MAX_FRAME - self.frame.len() {
                    return Err(());
                }
                if !self.frame.is_empty() {
                    self.frame.push(b'\n');
                }
                self.frame.extend_from_slice(data);
            }
            self.line.clear();
        }
        Ok(())
    }
}

struct Run {
    cancel: watch::Sender<bool>,
    stopping: bool,
}

#[derive(Clone, Default)]
pub(crate) struct Turns(Arc<Mutex<HashMap<String, Run>>>);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TurnEvent<'a> {
    client_request_id: &'a str,
    seq: u32,
    event: Value,
}

impl Turns {
    fn reserve(&self, key: &str) -> Reply<watch::Receiver<bool>> {
        let mut runs = self.0.lock().map_err(|_| Failure::code("server"))?;
        if runs.len() >= MAX_RUNS || runs.contains_key(key) {
            return Err(Failure::code("busy"));
        }
        let (cancel, receiver) = watch::channel(false);
        runs.insert(
            key.to_owned(),
            Run {
                cancel,
                stopping: false,
            },
        );
        Ok(receiver)
    }

    fn finish(&self, key: &str) -> bool {
        self.0
            .lock()
            .ok()
            .and_then(|mut runs| runs.remove(key))
            .is_some_and(|run| run.stopping)
    }

    fn mark(&self, key: &str, stopping: bool) -> bool {
        self.0.lock().is_ok_and(|mut runs| {
            runs.get_mut(key)
                .map(|run| run.stopping = stopping)
                .is_some()
        })
    }

    fn cancel(&self, key: &str) {
        if let Ok(runs) = self.0.lock()
            && let Some(run) = runs.get(key)
        {
            let _ = run.cancel.send(true);
        }
    }
}

async fn receive(
    account: &Account,
    lease: &AccountReadLease,
    request: reqwest::RequestBuilder,
    mut cancel: watch::Receiver<bool>,
    mut deliver: impl FnMut(Value),
) -> Reply<()> {
    let interrupted = || Failure::code("interrupted");
    let mut response = tokio::select! {
        biased;
        _ = cancel.changed() => return Err(interrupted()),
        result = request.send() => result.map_err(|_| Failure::code("offline"))?,
    };
    if !response.status().is_success() {
        return Err(refusal(account, lease, response).await);
    }
    let streaming = response
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.starts_with("text/event-stream"));
    if !streaming {
        return Err(Failure::code("server"));
    }
    let mut sse = Sse::default();
    loop {
        let next = tokio::time::timeout(IDLE, response.chunk());
        tokio::pin!(next);
        let chunk = loop {
            tokio::select! {
                biased;
                _ = cancel.changed() => return Err(interrupted()),
                result = &mut next => break result
                    .map_err(|_| interrupted())?
                    .map_err(|_| interrupted())?
                    .ok_or_else(interrupted)?,
                _ = tokio::time::sleep(RECHECK) => {
                    account.current_read(lease, false).map_err(|_| Failure::code("signed-out"))?;
                }
            }
        };
        sse.push(&chunk, &mut deliver).map_err(|()| interrupted())?;
        if sse.ended {
            return Ok(());
        }
    }
}

#[tauri::command]
pub(crate) fn desktop_workspace_stream(
    window: WebviewWindow,
    account: State<'_, Account>,
    turns: State<'_, Turns>,
    turn: Turn,
) -> Reply<()> {
    if !crate::pet_window::companion_window(&window) {
        return Err(Failure::code("forbidden"));
    }
    stream(&account, &turns, turn, move |event| {
        let _ = window.emit_to(EventTarget::webview_window(window.label()), EVENT, event);
    })
}

pub(crate) fn stream(
    account: &Account,
    turns: &Turns,
    turn: Turn,
    mut deliver: impl FnMut(TurnEvent<'_>) + Send + 'static,
) -> Reply<()> {
    if !turn.valid() {
        return Err(Failure::code("invalid"));
    }
    let body = serde_json::to_vec(&turn).map_err(|_| Failure::code("invalid"))?;
    if body.len() > MAX_REQUEST {
        return Err(Failure::code("too-large"));
    }
    let (client, lease, token) = account.reader().map_err(|_| Failure::code("signed-out"))?;
    let request = client
        .post(native_api!("/workspace/stream"))
        .timeout(TOTAL)
        .bearer_auth(token)
        .header(header::ACCEPT, "text/event-stream")
        .header(header::CONTENT_TYPE, "application/json")
        .body(body);
    let key = turn.client_request_id;
    let cancel = turns.reserve(&key)?;
    let turns = turns.clone();
    let account = account.clone();
    tauri::async_runtime::spawn(async move {
        let mut seq = 0;
        let mut emit = |event: Value| {
            seq += 1;
            deliver(TurnEvent {
                client_request_id: &key,
                seq,
                event,
            });
        };
        let result = receive(&account, &lease, request, cancel, &mut emit).await;
        let stopped = turns.finish(&key);
        if let Err(failure) = result {
            emit(if stopped {
                json!({ "status": "stopped" })
            } else {
                json!({ "status": "failed", "code": failure.code, "message": failure.message })
            });
        }
    });
    Ok(())
}

#[tauri::command]
pub(crate) async fn desktop_workspace_stop(
    window: WebviewWindow,
    account: State<'_, Account>,
    turns: State<'_, Turns>,
    client_request_id: String,
) -> Reply<()> {
    if !crate::pet_window::companion_window(&window) {
        return Err(Failure::code("forbidden"));
    }
    stop(&account, &turns, client_request_id).await
}

pub(crate) async fn stop(account: &Account, turns: &Turns, client_request_id: String) -> Reply<()> {
    if !canonical_uuid(&client_request_id) {
        return Err(Failure::code("forbidden"));
    }
    if !turns.mark(&client_request_id, true) {
        return Ok(());
    }
    let input = json!({ "clientRequestId": client_request_id });
    if let Err(failure) = call(account, "chat-stop", &input).await {
        turns.mark(&client_request_id, false);
        return Err(failure);
    }
    let turns = turns.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(STOP_GRACE).await;
        turns.cancel(&client_request_id);
    });
    Ok(())
}

fn media_path(url: &str) -> Option<&str> {
    let path = url.strip_prefix(PUBLIC_ORIGIN).unwrap_or(url);
    path.strip_prefix(MEDIA)
        .is_some_and(canonical_uuid)
        .then_some(path)
}

#[tauri::command]
pub(crate) async fn desktop_workspace_image(
    window: WebviewWindow,
    account: State<'_, Account>,
    url: String,
) -> Reply<String> {
    if !crate::pet_window::companion_window(&window) {
        return Err(Failure::code("forbidden"));
    }
    image(&account, &url).await
}

pub(crate) async fn image(account: &Account, url: &str) -> Reply<String> {
    let path = media_path(url).ok_or_else(|| Failure::code("invalid"))?;
    let link = call(
        account,
        "media-link",
        &json!({ "id": &path[MEDIA.len()..] }),
    )
    .await?;
    let link = link
        .get("path")
        .and_then(Value::as_str)
        .filter(|link| {
            link.strip_prefix(path)
                .is_some_and(|rest| rest.starts_with('?'))
        })
        .ok_or_else(|| Failure::code("invalid"))?;
    let (client, _, _) = account.reader().map_err(|_| Failure::code("signed-out"))?;
    let response = client
        .get(format!("{ORIGIN}{link}"))
        .timeout(CALL)
        .send()
        .await
        .map_err(|_| Failure::code("offline"))?;
    if response.status() != StatusCode::OK {
        return Err(Failure::code(failure_code(response.status())));
    }
    let mime = response
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .filter(|v| matches!(*v, "image/png" | "image/jpeg" | "image/webp" | "image/gif"))
        .map(str::to_owned)
        .ok_or_else(|| Failure::code("invalid"))?;
    let data = bytes(response, MAX_MEDIA).await?;
    Ok(format!("data:{mime};base64,{}", STANDARD.encode(data)))
}

pub(crate) fn external_link(raw: &str) -> Option<Url> {
    if raw.len() > 2_048 || raw.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return None;
    }
    let url = Url::parse(raw).ok()?;
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1"));
    ((url.scheme() == "https" || (url.scheme() == "http" && local))
        && url.host_str().is_some()
        && url.username().is_empty()
        && url.password().is_none())
    .then_some(url)
}

fn notice(raw: &str, limit: usize) -> Option<String> {
    let text: String = raw
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .take(limit)
        .collect();
    let text = text.trim();
    (!text.is_empty()).then(|| text.to_owned())
}

#[tauri::command]
pub(crate) fn desktop_notify(window: WebviewWindow, title: String, body: String) -> Reply<()> {
    use tauri_plugin_notification::NotificationExt;
    if !crate::packaged_workspace_window(&window) {
        return Err(Failure::code("forbidden"));
    }
    if window.is_focused().unwrap_or(true) {
        return Ok(());
    }
    let title = notice(&title, 100).ok_or_else(|| Failure::code("invalid"))?;
    let body = notice(&body, 200).ok_or_else(|| Failure::code("invalid"))?;
    window
        .notification()
        .builder()
        .title(title)
        .body(body)
        .show()
        .map_err(|_| Failure::code("server"))
}

#[tauri::command]
pub(crate) fn desktop_open_link(window: WebviewWindow, url: String) -> Reply<()> {
    if !crate::pet_window::companion_window(&window) || !window.is_focused().unwrap_or(false) {
        return Err(Failure::code("forbidden"));
    }
    let url = external_link(&url).ok_or_else(|| Failure::code("invalid"))?;
    open_system_browser(url.as_str()).map_err(|_| Failure::code("server"))
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "11111111-2222-4333-8444-555555555555";

    #[test]
    fn notices_are_short_single_line_text() {
        assert_eq!(notice(" a\nb ", 100).as_deref(), Some("a b"));
        assert_eq!(notice(&"x".repeat(500), 100).unwrap().len(), 100);
        assert!(notice("\u{7}\n", 100).is_none());
    }

    fn turn(extra: Value) -> Result<Turn, serde_json::Error> {
        let mut base = json!({"message":"hi","model":"auto","clientRequestId":ID});
        for (key, value) in extra.as_object().unwrap() {
            base[key] = value.clone();
        }
        serde_json::from_value(base)
    }

    #[test]
    fn turn_is_bounded_and_rejects_unknown_fields() {
        assert!(turn(json!({})).unwrap().valid());
        assert!(
            turn(json!({"conversationId":7,"mode":"search"}))
                .unwrap()
                .valid()
        );
        for preset in [-1, 12] {
            assert!(turn(json!({"presetId":preset})).unwrap().valid());
        }
        assert!(!turn(json!({"presetId":0})).unwrap().valid());
        assert!(
            !turn(json!({"presetId":3,"conversationId":7}))
                .unwrap()
                .valid()
        );
        for file in [
            json!({"artifactKind":"doc"}),
            json!({"routePreference":"economy"}),
            json!({"artifactId":"00000000-0000-4000-8000-000000000001"}),
        ] {
            assert!(turn(file).unwrap().valid());
        }
        assert!(turn(json!({"userId":1})).is_err());
        for bad in [
            json!({"message":" "}),
            json!({"message":"x".repeat(2_001)}),
            json!({"model":"../x"}),
            json!({"model":""}),
            json!({"clientRequestId":"x"}),
            json!({"conversationId":0}),
            json!({"mode":"shell"}),
            json!({"artifactId":"../x"}),
            json!({"artifactKind":"virus"}),
            json!({"routePreference":"free"}),
        ] {
            assert!(!turn(bad).unwrap().valid());
        }
    }

    #[test]
    fn stream_joins_split_frames_ignores_comments_and_ends_once() {
        let mut sse = Sse::default();
        let mut seen = Vec::new();
        let wire = ": ping\n\nevent: x\ndata: {\"token\":\"\u{43f}\"}\r\n\r\ndata: {\"status\":\"done\"}\n\ndata: {\"token\":\"late\"}\n\n";
        for part in wire.as_bytes().chunks(3) {
            sse.push(part, |value| seen.push(value)).unwrap();
        }
        assert!(sse.ended);
        assert_eq!(seen, [json!({"token":"\u{43f}"}), json!({"status":"done"})]);
        assert!(Sse::default().push(b"data: [1]\n\n", |_| ()).is_err());
        assert!(Sse::default().push(b"data: {\n\n", |_| ()).is_err());
    }

    #[test]
    fn runs_are_limited_and_remember_a_requested_stop() {
        let turns = Turns::default();
        for key in ["a", "b", "c", "d"] {
            assert!(turns.reserve(key).is_ok());
        }
        assert!(turns.reserve("e").is_err());
        assert!(turns.mark("a", true));
        assert!(turns.finish("a"));
        assert!(!turns.finish("b"));
        assert!(!turns.mark("a", true));
    }

    #[test]
    fn links_and_media_stay_on_expected_targets() {
        assert!(external_link("https://example.org/a?b=1").is_some());
        assert!(external_link("http://localhost:3000/a").is_some());
        assert!(external_link("http://127.0.0.1:8080").is_some());
        for bad in [
            "http://example.org",
            "http://localhost.example.org",
            "file:///C:/x",
            "javascript:alert(1)",
            "https://user@example.org",
            "https://example.org/a b",
        ] {
            assert!(external_link(bad).is_none(), "{bad}");
        }
        assert!(media_path(&format!("https://genyxo.com/api/chat/media/{ID}")).is_some());
        assert!(media_path(&format!("https://example.org/api/chat/media/{ID}")).is_none());
        assert!(media_path("/api/chat/media/../users").is_none());
    }

    #[test]
    fn an_operation_the_server_does_not_know_is_not_a_missing_item() {
        let missing = json!({"detail":"Chat not found"});
        let unknown = json!({"detail":"native_workspace_not_found"});
        assert!(unknown_operation(StatusCode::NOT_FOUND, &unknown));
        assert!(!unknown_operation(StatusCode::NOT_FOUND, &missing));
        assert!(!unknown_operation(StatusCode::FORBIDDEN, &unknown));
    }

    #[test]
    fn only_human_readable_problem_text_reaches_the_window() {
        assert_eq!(
            readable(&json!({"detail":"Not enough credits"})).as_deref(),
            Some("Not enough credits")
        );
        assert!(readable(&json!({"detail":"invalid_id"})).is_none());
        assert!(readable(&json!({"detail":["x"]})).is_none());
    }
}
