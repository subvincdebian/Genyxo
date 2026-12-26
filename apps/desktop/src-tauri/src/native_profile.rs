//! Bounded Account profile, usage and consented display name. Never a WebView HTTP proxy.
use crate::native_account::{Account, json};
use reqwest::StatusCode;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use tauri::{State, WebviewWindow};

const PROFILE: &str = crate::native_account::native_api!("/profile");
const NAME: &str = crate::native_account::native_api!("/profile/name");
const USAGE: &str = crate::native_account::native_api!("/usage/");
const UNAVAILABLE: &str = "Account data unavailable";
const MAX_SAFE: u64 = 9_007_199_254_740_991;
const PERIODS: [u8; 3] = [7, 30, 90];

fn value(v: f64) -> bool {
    v.is_finite() && (0.0..=MAX_SAFE as f64).contains(&v)
}

fn field(s: &str, max: usize) -> bool {
    !s.is_empty() && s.trim() == s && s.chars().count() <= max && !s.chars().any(char::is_control)
}

fn date_format(s: &str) -> bool {
    let b = s.as_bytes();
    if b.len() != 10
        || !b.iter().enumerate().all(|(i, c)| {
            if i == 4 || i == 7 {
                *c == b'-'
            } else {
                c.is_ascii_digit()
            }
        })
    {
        return false;
    }
    let year = s[..4].parse::<u16>().unwrap_or_default();
    let month = s[5..7].parse::<u8>().unwrap_or_default();
    let day = s[8..].parse::<u8>().unwrap_or_default();
    let leap = year.is_multiple_of(4) && (!year.is_multiple_of(100) || year.is_multiple_of(400));
    let last = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        2 => 28,
        _ => 0,
    };
    year > 0 && day > 0 && day <= last
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Profile {
    version: u8,
    name: Option<String>,
    email: Option<String>,
}

impl Profile {
    fn valid(&self) -> bool {
        self.version == 1
            && self.name.as_ref().is_none_or(|s| field(s, 120))
            && self.email.as_ref().is_none_or(|s| {
                field(s, 254)
                    && s.is_ascii()
                    && s.contains('@')
                    && !s.chars().any(char::is_whitespace)
            })
    }
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Day {
    date: String,
    credits: f64,
    requests: u64,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Model {
    name: String,
    credits: f64,
    requests: u64,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Usage {
    version: u8,
    period: u8,
    timezone: String,
    days: Vec<Day>,
    total_credits: f64,
    requests: u64,
    models: Vec<Model>,
    credits_balance: f64,
}

impl Usage {
    fn valid(&self, period: u8) -> bool {
        self.version == 1
            && self.period == period
            && PERIODS.contains(&period)
            && self.timezone == "UTC"
            && self.days.len() == period as usize
            && self.requests <= MAX_SAFE
            && value(self.total_credits)
            && value(self.credits_balance)
            && self
                .days
                .iter()
                .all(|d| date_format(&d.date) && value(d.credits) && d.requests <= MAX_SAFE)
            && self.days.windows(2).all(|d| d[0].date < d[1].date)
            && self.models.len() <= 64
            && {
                let mut names = HashSet::new();
                self.models.iter().all(|m| {
                    field(&m.name, 120)
                        && value(m.credits)
                        && m.requests <= MAX_SAFE
                        && names.insert(&m.name)
                })
            }
    }
}

#[derive(Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub(crate) enum UsageReply {
    Ready { data: Usage },
    ConsentRequired,
}

#[derive(Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub(crate) enum ProfileReply {
    Ready { data: Profile },
    ConsentRequired,
}

#[tauri::command]
pub(crate) async fn desktop_account_profile(
    window: WebviewWindow,
    account: State<'_, Account>,
) -> Result<ProfileReply, &'static str> {
    if !crate::packaged_workspace_window(&window) {
        return Err(UNAVAILABLE);
    }
    let (client, lease, token) = account.reader()?;
    let response = client
        .get(PROFILE)
        .bearer_auth(&token)
        .send()
        .await
        .map_err(|_| UNAVAILABLE)?;
    if response.status() == StatusCode::UNAUTHORIZED {
        account.current_read(&lease, true)?;
    }
    if response.status() == StatusCode::FORBIDDEN {
        account.current_read(&lease, false)?;
        return Ok(ProfileReply::ConsentRequired);
    }
    let profile: Profile = json(response, StatusCode::OK, 4_096)
        .await
        .map_err(|_| UNAVAILABLE)?;
    account.current_read(&lease, false)?;
    profile
        .valid()
        .then_some(ProfileReply::Ready { data: profile })
        .ok_or(UNAVAILABLE)
}

#[tauri::command]
pub(crate) async fn desktop_account_usage(
    window: WebviewWindow,
    account: State<'_, Account>,
    period: u8,
) -> Result<UsageReply, &'static str> {
    if !crate::packaged_workspace_window(&window) || !PERIODS.contains(&period) {
        return Err(UNAVAILABLE);
    }
    let (client, lease, token) = account.reader()?;
    let response = client
        .get(format!("{USAGE}{period}"))
        .bearer_auth(&token)
        .send()
        .await
        .map_err(|_| UNAVAILABLE)?;
    if response.status() == StatusCode::UNAUTHORIZED {
        account.current_read(&lease, true)?;
    }
    if response.status() == StatusCode::FORBIDDEN {
        account.current_read(&lease, false)?;
        return Ok(UsageReply::ConsentRequired);
    }
    let data: Usage = json(response, StatusCode::OK, 131_072)
        .await
        .map_err(|_| UNAVAILABLE)?;
    account.current_read(&lease, false)?;
    if !data.valid(period) {
        return Err(UNAVAILABLE);
    }
    Ok(UsageReply::Ready { data })
}

// Reject control/format separators at this boundary as well as in the server.
// Names are displayed literally; no HTML parsing or locale/case conversion.
fn name_scalar(c: char) -> bool {
    !c.is_control()
        && !matches!(c, '<' | '>' | '\u{61c}' | '\u{200e}' | '\u{200f}' |
            '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
}

fn expected_name(s: &str) -> bool {
    s.len() <= 1020 && s.chars().count() <= 255 && s.chars().all(name_scalar)
}

fn new_name(s: &str) -> bool {
    expected_name(s) && (2..=50).contains(&s.chars().count()) && s == s.trim()
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct NameBaseline {
    version: u8,
    expected_name: Option<String>,
}

impl NameBaseline {
    fn valid(&self) -> bool {
        self.version == 1 && self.expected_name.as_deref().is_none_or(expected_name)
    }
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct NameWrite {
    name: String,
    expected_name: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "status", rename_all = "camelCase", deny_unknown_fields)]
pub(crate) enum NameSaved {
    Saved { name: String },
    Unchanged { name: String },
}

impl NameSaved {
    fn name(&self) -> &str {
        match self {
            Self::Saved { name } | Self::Unchanged { name } => name,
        }
    }
}

#[derive(Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub(crate) enum NameAccess {
    Editable { data: NameBaseline },
    ConsentRequired,
    NotEditable,
}

#[derive(Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub(crate) enum NameResult {
    Confirmed { data: NameSaved },
    Invalid,
    Conflict,
    ConsentRequired,
    Uncertain,
}

async fn fetch_name_baseline(
    client: &reqwest::Client,
    token: &str,
    account: &Account,
    lease: &crate::native_account::AccountReadLease,
) -> Result<NameAccess, &'static str> {
    let response = client
        .get(NAME)
        .bearer_auth(token)
        .send()
        .await
        .map_err(|_| UNAVAILABLE)?;
    let code = response.status();
    account.current_read(lease, code == StatusCode::UNAUTHORIZED)?;
    if code == StatusCode::FORBIDDEN {
        return Ok(NameAccess::ConsentRequired);
    }
    if code == StatusCode::CONFLICT {
        return Ok(NameAccess::NotEditable);
    }
    let data: NameBaseline = json(response, StatusCode::OK, 4096)
        .await
        .map_err(|_| UNAVAILABLE)?;
    account.current_read(lease, false)?;
    if !data.valid() {
        return Err(UNAVAILABLE);
    }
    Ok(NameAccess::Editable { data })
}

#[tauri::command]
pub(crate) async fn desktop_account_name_state(
    window: WebviewWindow,
    account: State<'_, Account>,
) -> Result<NameAccess, &'static str> {
    if !crate::packaged_workspace_window(&window) {
        return Err(UNAVAILABLE);
    }
    let (client, lease, token) = account.reader()?;
    fetch_name_baseline(client, &token, &account, &lease).await
}

#[tauri::command]
pub(crate) async fn desktop_account_save_name(
    window: WebviewWindow,
    account: State<'_, Account>,
    request: NameWrite,
) -> Result<NameResult, &'static str> {
    if !crate::packaged_workspace_window(&window) {
        return Err(UNAVAILABLE);
    }
    if !new_name(&request.name)
        || request
            .expected_name
            .as_deref()
            .is_some_and(|s| !expected_name(s))
    {
        return Ok(NameResult::Invalid);
    }
    let (client, lease, token) = account.reader()?;
    match fetch_name_baseline(client, &token, &account, &lease).await? {
        NameAccess::ConsentRequired => return Ok(NameResult::ConsentRequired),
        NameAccess::NotEditable => return Ok(NameResult::Conflict),
        NameAccess::Editable { data } if data.expected_name != request.expected_name => {
            return Ok(NameResult::Conflict);
        }
        NameAccess::Editable { .. } => (),
    }
    account.current_read(&lease, false)?;
    // One POST per explicitly confirmed operation. No redirect, optimistic success,
    // browser fallback, or automatic retry in client, renderer or HTTP wrapper.
    let response = match client
        .post(NAME)
        .bearer_auth(&token)
        .json(&request)
        .send()
        .await
    {
        Ok(response) => response,
        Err(_) => {
            account.current_read(&lease, false)?;
            return Ok(NameResult::Uncertain);
        }
    };
    let code = response.status();
    account.current_read(&lease, code == StatusCode::UNAUTHORIZED)?;
    let result = match code {
        StatusCode::OK => match json::<NameSaved>(response, StatusCode::OK, 4096).await {
            Ok(data) if data.name() == request.name && new_name(data.name()) => {
                NameResult::Confirmed { data }
            }
            _ => NameResult::Uncertain,
        },
        StatusCode::CONFLICT => NameResult::Conflict,
        StatusCode::BAD_REQUEST => NameResult::Invalid,
        StatusCode::FORBIDDEN => NameResult::ConsentRequired,
        _ => NameResult::Uncertain,
    };
    account.current_read(&lease, false)?;
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn name_permission_is_exact_and_unsafe_writes_are_rejected() {
        assert_eq!(
            serde_json::to_value(NameAccess::ConsentRequired).unwrap(),
            json!({"state":"consentRequired"})
        );
        let baseline: NameBaseline =
            serde_json::from_value(json!({"version":1,"expectedName":"  Exact value  "})).unwrap();
        assert!(baseline.valid());
        assert!(expected_name(""));
        assert!(expected_name(&"🔥".repeat(255)));
        assert!(!expected_name(&"🔥".repeat(256)));
        for value in [
            "",
            "a",
            "n\u{200e}ame",
            "add <html>",
            "  spacing  ",
            "two\nlines",
        ] {
            assert!(!new_name(value));
        }
        assert!(new_name("José"));
        assert!(
            serde_json::from_value::<NameSaved>(
                json!({"status":"saved","name":"Alex","accountId":2})
            )
            .is_err()
        );
    }

    #[test]
    fn profile_and_usage_reject_private_or_unexpected_shape() {
        let identity: Profile =
            serde_json::from_value(json!({"version":1,"name":"A","email":"a@example.invalid"}))
                .unwrap();
        assert!(identity.valid());
        assert!(serde_json::from_value::<Profile>(json!({"version":1,"name":"A","email":"a@example.invalid","access_token":"unexpected"})).is_err());
        assert!(date_format("2028-02-29"));
        assert!(!date_format("2027-02-29"));
        assert_eq!(
            serde_json::to_value(UsageReply::ConsentRequired).unwrap(),
            json!({"state":"consentRequired"})
        );
        let mut usage: Usage = serde_json::from_value(json!({"version":1,"period":7,"timezone":"UTC","days":(1..=7).map(|i|json!({"date":format!("2026-12-{i:02}"),"credits":0.0,"requests":0})).collect::<Vec<_>>(),"totalCredits":0.0,"requests":0,"models":[],"creditsBalance":12.75})).unwrap();
        assert!(usage.valid(7));
        assert!(!usage.valid(30));
        usage.days[1].date = usage.days[0].date.clone();
        assert!(!usage.valid(7));
    }
}
