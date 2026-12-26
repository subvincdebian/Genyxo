//! Packaged Windows LAB only. The authenticated transport is owned by LabAuth;
//! this code accepts no origin, model, credential or conversation from IPC.
use crate::native_account_lab::{LabAuth, LabLease};
use reqwest::{RequestBuilder, StatusCode, header};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{Emitter, EventTarget, State, WebviewWindow};
use tokio::sync::oneshot;

const PATH: &str = "/chat/stream";
const EVENT: &str = "lab-chat-event";
const MAX_PROMPT: usize = 4_096;
const MAX_TOKEN: usize = 8_192;
const MAX_OUTPUT: usize = 65_536;
const MAX_WIRE: usize = 131_072;
const MAX_FRAME: usize = 16_384;
const MAX_EVENTS: usize = 256;
const MAX_STARTS: usize = 256;
const DEADLINE: Duration = Duration::from_secs(120);
const CHECK_AUTH: Duration = Duration::from_millis(200);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct LabChatRequest {
    request_id: String,
    prompt: String,
}

fn valid_id(id: &str) -> bool {
    (8..=64).contains(&id.len())
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}

impl LabChatRequest {
    fn validate(&self) -> Result<(), &'static str> {
        if !valid_id(&self.request_id) {
            return Err("invalid-request-id");
        }
        if self.prompt.len() > MAX_PROMPT || self.prompt.trim().is_empty() {
            return Err("invalid-prompt");
        }
        Ok(())
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PostBody<'a> {
    message: &'a str,
    model: &'static str,
    client_request_id: &'a str,
}

#[derive(Clone, Serialize)]
#[serde(tag = "type", rename_all = "lowercase")]
enum EventKind {
    Token { token: String },
    Done,
    Cancelled,
    Error,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RendererEvent<'a> {
    request_id: &'a str,
    seq: u32,
    #[serde(flatten)]
    kind: EventKind,
}

#[derive(Default)]
pub(crate) struct LabChat {
    inner: Mutex<Gate>,
}

#[derive(Default)]
struct Gate {
    active: Option<Active>,
    // Finite no-retry fence. Exhaustion fails closed instead of evicting IDs.
    seen: HashSet<String>,
}

struct Active {
    id: String,
    lease: Arc<LabLease>,
    cancel: Option<oneshot::Sender<()>>,
}

struct InFlight<'a> {
    chat: &'a LabChat,
    id: &'a str,
}

impl Drop for InFlight<'_> {
    fn drop(&mut self) {
        if let Ok(mut gate) = self.chat.inner.lock()
            && gate
                .active
                .as_ref()
                .is_some_and(|active| active.id == self.id)
        {
            gate.active = None;
        }
    }
}

impl LabChat {
    fn reserve<'a>(
        &'a self,
        id: &'a str,
        lease: Arc<LabLease>,
    ) -> Result<(InFlight<'a>, oneshot::Receiver<()>), &'static str> {
        let mut gate = self.inner.lock().map_err(|_| "chat-unavailable")?;
        if gate.active.is_some() {
            return Err("chat-busy");
        }
        if gate.seen.contains(id) {
            return Err("request-id-already-used");
        }
        if gate.seen.len() >= MAX_STARTS {
            return Err("lab-request-limit");
        }
        let (send, recv) = oneshot::channel();
        gate.seen.insert(id.to_owned());
        gate.active = Some(Active {
            id: id.to_owned(),
            lease,
            cancel: Some(send),
        });
        Ok((InFlight { chat: self, id }, recv))
    }
}

fn emit(
    window: &WebviewWindow,
    request_id: &str,
    seq: &mut u32,
    kind: EventKind,
) -> Result<(), &'static str> {
    if !crate::lab_main_window(window) {
        return Err("window-unavailable");
    }
    *seq += 1;
    window
        .emit_to(
            EventTarget::webview_window(window.label()),
            EVENT,
            RendererEvent {
                request_id,
                seq: *seq,
                kind,
            },
        )
        .map_err(|_| "window-unavailable")
}

#[tauri::command]
pub(crate) async fn lab_chat_start(
    window: WebviewWindow,
    auth: State<'_, LabAuth>,
    chat: State<'_, LabChat>,
    request: LabChatRequest,
) -> Result<(), &'static str> {
    if !crate::lab_main_window(&window) {
        return Err("lab-window-required");
    }
    request.validate()?;
    let (post, lease) = auth.authorized_post(PATH)?;
    let lease = Arc::new(lease);
    if !auth.lease_is_current(&lease) {
        return Err("session-changed");
    }
    let (_active, mut cancel) = chat.reserve(&request.request_id, Arc::clone(&lease))?;
    let post = post
        .header(header::ACCEPT, "text/event-stream")
        .json(&PostBody {
            message: &request.prompt,
            model: "lab-deterministic",
            client_request_id: &request.request_id,
        });
    let mut seq = 0;
    let terminal = {
        let stream = consume(post, |token| {
            auth.with_current_lease(&lease, || {
                emit(
                    &window,
                    &request.request_id,
                    &mut seq,
                    EventKind::Token { token },
                )
            })
        });
        let bound = tokio::time::timeout(DEADLINE, stream);
        tokio::pin!(bound);
        let mut tick = tokio::time::interval(CHECK_AUTH);
        loop {
            tokio::select! {
                biased;
                _ = &mut cancel => break EventKind::Cancelled,
                result = &mut bound => {
                    break if matches!(result, Ok(Ok(()))) {
                        EventKind::Done
                    } else {
                        EventKind::Error
                    };
                }
                _ = tick.tick() => {
                    if !auth.lease_is_current(&lease) || !crate::lab_main_window(&window) {
                        return Err("session-changed");
                    }
                }
            }
        }
    };
    // Dropping consume closes the HTTP body after a local stop. No remotely
    // confirmed cancel or retry is implied by the terminal cancelled event.
    auth.with_current_lease(&lease, || {
        emit(&window, &request.request_id, &mut seq, terminal)
    })
}

#[tauri::command]
pub(crate) fn lab_chat_stop(
    window: WebviewWindow,
    auth: State<'_, LabAuth>,
    chat: State<'_, LabChat>,
    request_id: String,
) -> Result<bool, &'static str> {
    if !crate::lab_main_window(&window) {
        return Err("lab-window-required");
    }
    if !valid_id(&request_id) {
        return Err("invalid-request-id");
    }
    let mut gate = chat.inner.lock().map_err(|_| "chat-unavailable")?;
    let Some(active) = gate.active.as_mut() else {
        return Ok(false);
    };
    if active.id != request_id || !auth.lease_is_current(&active.lease) {
        return Ok(false);
    }
    Ok(active
        .cancel
        .take()
        .is_some_and(|send| send.send(()).is_ok()))
}

async fn consume(
    post: RequestBuilder,
    mut token: impl FnMut(String) -> Result<(), &'static str>,
) -> Result<(), &'static str> {
    let mut res = post.send().await.map_err(|_| "network-error")?;
    let sse = res
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(';').next())
        .is_some_and(|value| value.trim().eq_ignore_ascii_case("text/event-stream"));
    if res.status() != StatusCode::OK
        || !sse
        || res
            .content_length()
            .is_some_and(|size| size > MAX_WIRE as u64)
    {
        return Err("unexpected-response");
    }
    let mut decoder = Sse::default();
    while let Some(chunk) = res.chunk().await.map_err(|_| "network-error")? {
        decoder.feed(&chunk, &mut token)?;
        if decoder.done {
            return Ok(());
        }
    }
    Err("incomplete-stream")
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Wire {
    Status(WireStatus),
    Token(WireToken),
}

#[derive(Deserialize)]
#[serde(
    tag = "status",
    rename_all = "lowercase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
enum WireStatus {
    Conversation {
        conversation_id: u64,
    },
    Done {
        message_id: u64,
        credit_balance: u64,
    },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct WireToken {
    conversation_id: u64,
    token: String,
}

#[derive(Default)]
struct Sse {
    wire_bytes: usize,
    output_bytes: usize,
    events: usize,
    line: Vec<u8>,
    data: Vec<u8>,
    conversation: Option<u64>,
    done: bool,
}

impl Sse {
    fn feed(
        &mut self,
        bytes: &[u8],
        token: &mut impl FnMut(String) -> Result<(), &'static str>,
    ) -> Result<(), &'static str> {
        self.wire_bytes = self.wire_bytes.saturating_add(bytes.len());
        if self.wire_bytes > MAX_WIRE {
            return Err("stream-too-large");
        }
        for b in bytes {
            if *b == b'\n' {
                if self.line.last() == Some(&b'\r') {
                    self.line.pop();
                }
                if self.line.is_empty() {
                    self.record(token)?;
                } else if let Some(value) = self.line.strip_prefix(b"data:") {
                    let value = value.strip_prefix(b" ").unwrap_or(value);
                    if self.done || self.data.len() + 1 + value.len() > MAX_FRAME {
                        return Err("invalid-frame");
                    }
                    if !self.data.is_empty() {
                        self.data.push(b'\n');
                    }
                    self.data.extend_from_slice(value);
                } else if !self.line.starts_with(b":") {
                    return Err("invalid-field");
                }
                self.line.clear();
            } else {
                if self.line.len() == MAX_FRAME {
                    return Err("line-too-large");
                }
                self.line.push(*b);
            }
        }
        Ok(())
    }

    fn record(
        &mut self,
        token: &mut impl FnMut(String) -> Result<(), &'static str>,
    ) -> Result<(), &'static str> {
        if self.data.is_empty() {
            return Ok(());
        }
        self.events += 1;
        if self.done || self.events > MAX_EVENTS {
            return Err("event-limit");
        }
        let packet = serde_json::from_slice::<Wire>(&self.data).map_err(|_| "invalid-event")?;
        self.data.clear();
        match packet {
            Wire::Status(WireStatus::Conversation { conversation_id })
                if conversation_id > 0 && self.conversation.is_none() =>
            {
                self.conversation = Some(conversation_id);
            }
            Wire::Token(WireToken {
                conversation_id,
                token: text,
            }) if Some(conversation_id) == self.conversation
                && !text.is_empty()
                && text.len() <= MAX_TOKEN =>
            {
                self.output_bytes += text.len();
                if self.output_bytes > MAX_OUTPUT {
                    return Err("output-limit");
                }
                token(text)?;
            }
            Wire::Status(WireStatus::Done {
                message_id,
                credit_balance,
            }) if self.conversation.is_some()
                && self.output_bytes > 0
                && message_id > 0
                && credit_balance == 0 =>
            {
                self.done = true;
            }
            _ => return Err("invalid-event-order"),
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const GOOD: &str = concat!(
        "data: {\"status\":\"conversation\",\"conversationId\":7}\r\n\r\n",
        ": fixture heartbeat\n",
        "data: {\"token\":\"Привіт 🧪\",\n",
        "data: \"conversationId\":7}\n\n",
        "data: {\"status\":\"done\",\"messageId\":8,\"creditBalance\":0}\n\n",
    );

    #[test]
    fn scoped_sse_handles_all_byte_boundaries_and_crlf() {
        for split in 0..=GOOD.len() {
            let mut decoder = Sse::default();
            let mut text = String::new();
            let mut token = |s: String| {
                text.push_str(&s);
                Ok(())
            };
            let (first, last) = GOOD.as_bytes().split_at(split);
            decoder.feed(first, &mut token).unwrap();
            decoder.feed(last, &mut token).unwrap();
            assert!(decoder.done);
            assert_eq!(text, "Привіт 🧪");
        }
    }

    #[test]
    fn rejects_wrong_conversation_or_malformed_and_unbounded_packets() {
        let malformed = [
            GOOD.replace("\"conversationId\":7}\n", "\"conversationId\":9}\n"),
            GOOD.replace("\"creditBalance\":0", "\"creditBalance\":1"),
            GOOD.replace("data: {\"token", "id: {\"token"),
            GOOD.replace("\"token\":", "\"token\":false,\"other\":"),
            GOOD.to_owned() + "data: {}\n\n",
            "\n".repeat(MAX_WIRE + 1),
            "x".repeat(MAX_FRAME + 1),
        ];
        for body in malformed {
            assert!(
                Sse::default()
                    .feed(body.as_bytes(), &mut |_| Ok(()))
                    .is_err()
            );
        }
        let mut decoder = Sse::default();
        decoder
            .feed(&GOOD.as_bytes()[..GOOD.len() - 1], &mut |_| Ok(()))
            .unwrap();
        assert!(!decoder.done);
    }

    #[test]
    fn enforces_prompt_utf8_limits_and_rejects_unexpected_fields() {
        let valid = |prompt: String| {
            LabChatRequest {
                request_id: "demo_R_123".into(),
                prompt,
            }
            .validate()
        };
        assert!(valid("🧪".repeat(MAX_PROMPT / 4)).is_ok());
        assert!(valid("🧪".repeat(MAX_PROMPT / 4 + 1)).is_err());
        assert!(valid(" \n\t".into()).is_err());
        assert!(!valid_id("a".repeat(65).as_str()));
        assert!(!valid_id("invalid/?"));
        assert!(
            serde_json::from_str::<LabChatRequest>(
                r#"{"requestId":"valid_R_42","prompt":"fixture","bearer":"must-not-be-accepted"}"#,
            )
            .is_err()
        );
    }

    #[test]
    fn rejects_oversized_decoded_output_and_unneeded_wire_fields() {
        let mut decoder = Sse::default();
        let conversation = b"data: {\"status\":\"conversation\",\"conversationId\":7}\n\n";
        let mut nonempty = 0;
        let mut on_token = |s: String| {
            nonempty += s.len();
            Ok(())
        };
        decoder.feed(conversation, &mut on_token).unwrap();
        let frame = |n| {
            format!(
                "data: {{\"token\":\"{}\",\"conversationId\":7}}\n\n",
                "x".repeat(n)
            )
        };
        for _ in 0..MAX_OUTPUT / MAX_TOKEN {
            decoder
                .feed(frame(MAX_TOKEN).as_bytes(), &mut on_token)
                .unwrap();
        }
        assert_eq!(
            decoder.feed(frame(1).as_bytes(), &mut on_token),
            Err("output-limit")
        );
        assert_eq!(nonempty, MAX_OUTPUT);
        let mut decoder = Sse::default();
        decoder.feed(conversation, &mut |_| Ok(())).unwrap();
        assert_eq!(
            decoder.feed(frame(MAX_TOKEN + 1).as_bytes(), &mut |_| Ok(())),
            Err("invalid-event-order")
        );
        assert!(Sse::default()
            .feed(b"data: {\"status\":\"conversation\",\"conversationId\":7,\"prompt\":\"unexpected\"}\n\n",
                  &mut |_| Ok(())).is_err());
    }

    #[test]
    fn renderer_events_expose_only_scoped_text_or_a_terminal_tag() {
        use serde_json::{json, to_value};
        for (kind, body) in [
            (
                EventKind::Token {
                    token: "synthetic 🧪".into(),
                },
                json!({"requestId":"valid_123","seq":1,"type":"token","token":"synthetic 🧪"}),
            ),
            (
                EventKind::Done,
                json!({"requestId":"valid_123","seq":1,"type":"done"}),
            ),
            (
                EventKind::Cancelled,
                json!({"requestId":"valid_123","seq":1,"type":"cancelled"}),
            ),
            (
                EventKind::Error,
                json!({"requestId":"valid_123","seq":1,"type":"error"}),
            ),
        ] {
            assert_eq!(
                to_value(RendererEvent {
                    request_id: "valid_123",
                    seq: 1,
                    kind
                })
                .unwrap(),
                body
            );
        }
    }
}
