use crate::{leave, packaged_workspace_window};
use serde::Serialize;
use std::{sync::Mutex, time::Duration};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use tauri_plugin_updater::{Update, UpdaterExt};

const EVENT: &str = "desktop:update";
const UNAVAILABLE: &str = "Update unavailable";
const CHECK_LIMIT: Duration = Duration::from_secs(15);

enum Phase {
    Idle,
    Checking,
    Available(Box<Update>),
    Downloading {
        version: String,
        percent: Option<u8>,
    },
    Ready(Box<Update>, Vec<u8>),
    Failed(Box<Update>),
    Restarting(String),
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
pub(crate) struct UpdateView {
    state: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    percent: Option<u8>,
}

impl Phase {
    fn view(&self) -> UpdateView {
        let (state, version, percent) = match self {
            Self::Idle => ("current", None, None),
            Self::Checking => ("checking", None, None),
            Self::Available(update) => ("available", Some(&update.version), None),
            Self::Downloading { version, percent } => ("downloading", Some(version), *percent),
            Self::Ready(update, _) => ("ready", Some(&update.version), None),
            Self::Failed(update) => ("failed", Some(&update.version), None),
            Self::Restarting(version) => ("restarting", Some(version), None),
        };
        UpdateView {
            state,
            version: version.cloned(),
            percent,
        }
    }
}

pub(crate) struct Updates(Mutex<Phase>);

impl Default for Updates {
    fn default() -> Self {
        Self(Mutex::new(Phase::Idle))
    }
}

fn percent(received: u64, total: Option<u64>) -> Option<u8> {
    let total = total.filter(|total| *total > 0)?;
    u8::try_from(received.min(total) * 100 / total).ok()
}

fn configured(app: &AppHandle) -> bool {
    app.config()
        .plugins
        .0
        .get("updater")
        .and_then(|updater| updater.get("pubkey"))
        .and_then(|key| key.as_str())
        .is_some_and(|key| !key.is_empty())
}

impl Updates {
    fn view(&self, app: &AppHandle) -> UpdateView {
        if !configured(app) {
            return UpdateView {
                state: "disabled",
                version: None,
                percent: None,
            };
        }
        self.0
            .lock()
            .map_or_else(|_| Phase::Idle.view(), |phase| phase.view())
    }

    fn change(&self, app: &AppHandle, next: impl FnOnce(&mut Phase) -> bool) -> bool {
        let Ok(mut phase) = self.0.lock() else {
            return false;
        };
        let changed = next(&mut phase);
        let view = phase.view();
        drop(phase);
        if changed {
            let _ = app.emit(EVENT, view);
        }
        changed
    }
}

fn allowed(window: &WebviewWindow) -> Result<(), &'static str> {
    if packaged_workspace_window(window) && configured(window.app_handle()) {
        Ok(())
    } else {
        Err(UNAVAILABLE)
    }
}

#[tauri::command]
pub(crate) fn desktop_update_status(
    window: WebviewWindow,
    updates: State<'_, Updates>,
) -> Result<UpdateView, &'static str> {
    if !packaged_workspace_window(&window) {
        return Err(UNAVAILABLE);
    }
    Ok(updates.view(window.app_handle()))
}

#[tauri::command]
pub(crate) async fn desktop_update_check(
    window: WebviewWindow,
    updates: State<'_, Updates>,
) -> Result<UpdateView, &'static str> {
    allowed(&window)?;
    let app = window.app_handle().clone();
    if !updates.change(&app, |phase| {
        let idle = matches!(phase, Phase::Idle | Phase::Available(_) | Phase::Failed(_));
        if idle {
            *phase = Phase::Checking;
        }
        idle
    }) {
        return Ok(updates.view(&app));
    }
    let exiting = app.clone();
    let found = match app
        .updater_builder()
        .timeout(CHECK_LIMIT)
        .on_before_exit(move || leave(&exiting))
        .build()
    {
        Ok(updater) => updater.check().await.map_err(|_| UNAVAILABLE),
        Err(_) => Err(UNAVAILABLE),
    };
    let result = found.as_ref().map(|_| ()).map_err(|error| *error);
    updates.change(&app, |phase| {
        *phase = match found {
            Ok(Some(mut update)) => {
                update.timeout = None;
                Phase::Available(Box::new(update))
            }
            Ok(None) | Err(_) => Phase::Idle,
        };
        true
    });
    result.map(|()| updates.view(&app))
}

#[tauri::command]
pub(crate) async fn desktop_update_download(
    window: WebviewWindow,
    updates: State<'_, Updates>,
) -> Result<UpdateView, &'static str> {
    allowed(&window)?;
    let app = window.app_handle().clone();
    let mut chosen = None;
    updates.change(&app, |phase| {
        let (Phase::Available(update) | Phase::Failed(update)) = phase else {
            return false;
        };
        let update = update.clone();
        *phase = Phase::Downloading {
            version: update.version.clone(),
            percent: None,
        };
        chosen = Some(update);
        true
    });
    let Some(update) = chosen else {
        return Ok(updates.view(&app));
    };
    let mut received = 0u64;
    let loaded = update
        .download(
            |chunk, total| {
                received += chunk as u64;
                let now = percent(received, total);
                updates.change(&app, |phase| match phase {
                    Phase::Downloading { percent, .. } if *percent != now => {
                        *percent = now;
                        true
                    }
                    _ => false,
                });
            },
            || {},
        )
        .await;
    updates.change(&app, |phase| {
        *phase = match loaded {
            Ok(bytes) => Phase::Ready(update, bytes),
            Err(_) => Phase::Failed(update),
        };
        true
    });
    Ok(updates.view(&app))
}

#[tauri::command]
pub(crate) async fn desktop_update_restart(
    window: WebviewWindow,
    updates: State<'_, Updates>,
) -> Result<UpdateView, &'static str> {
    allowed(&window)?;
    let app = window.app_handle().clone();
    let mut chosen = None;
    updates.change(&app, |phase| {
        if !matches!(phase, Phase::Ready(..)) {
            return false;
        }
        if let Phase::Ready(update, bytes) = std::mem::replace(phase, Phase::Idle) {
            *phase = Phase::Restarting(update.version.clone());
            chosen = Some((update, bytes));
        }
        true
    });
    if let Some((update, bytes)) = chosen {
        let installer = update.clone();
        let installed =
            tauri::async_runtime::spawn_blocking(move || installer.install(bytes)).await;
        if cfg!(target_os = "macos") && matches!(installed, Ok(Ok(()))) {
            app.request_restart();
            return Ok(updates.view(&app));
        }
        updates.change(&app, |phase| {
            *phase = Phase::Failed(update);
            true
        });
    }
    Ok(updates.view(&app))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn progress_never_leaves_its_range() {
        assert_eq!(percent(0, Some(200)), Some(0));
        assert_eq!(percent(50, Some(200)), Some(25));
        assert_eq!(percent(500, Some(200)), Some(100));
        assert_eq!(percent(5, Some(0)), None);
        assert_eq!(percent(5, None), None);
    }

    #[test]
    fn the_window_learns_only_state_version_and_progress() {
        let view = |phase: Phase| serde_json::to_value(phase.view()).unwrap();
        assert_eq!(view(Phase::Idle), serde_json::json!({"state": "current"}));
        assert_eq!(
            view(Phase::Downloading {
                version: "1.2.3".into(),
                percent: Some(40)
            }),
            serde_json::json!({"state": "downloading", "version": "1.2.3", "percent": 40})
        );
        assert_eq!(
            view(Phase::Restarting("1.2.3".into())),
            serde_json::json!({"state": "restarting", "version": "1.2.3"})
        );
    }
}
