#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(all(windows, feature = "native-account"))]
mod app_update;
#[cfg(all(windows, feature = "native-account"))]
mod code_documents;
#[cfg(all(windows, feature = "native-account"))]
mod code_remote;
#[cfg(all(windows, feature = "native-account"))]
mod code_review;
#[cfg(all(windows, feature = "native-account"))]
mod code_tasks;
#[cfg(all(windows, feature = "native-account"))]
mod code_terminal;
#[cfg(all(windows, feature = "native-account"))]
mod code_workspace;
#[cfg(all(windows, feature = "native-account"))]
mod desktop_prefs;
#[cfg(test)]
mod execution_gate;
#[cfg(all(windows, feature = "native-account"))]
mod font_files;
#[cfg(all(windows, feature = "native-account-lab"))]
mod lab_chat;
#[cfg(windows)]
mod menu_folder;
#[cfg(all(windows, not(feature = "native-account-lab")))]
mod menu_preview_move;
#[cfg(all(windows, not(feature = "native-account-lab")))]
mod menu_terminal;
#[cfg(windows)]
mod menu_window;
#[cfg(all(windows, feature = "native-account"))]
mod native_account;
#[cfg(all(windows, feature = "native-account-lab"))]
mod native_account_lab;
#[cfg(any(
    test,
    all(
        windows,
        any(feature = "native-account", feature = "native-account-lab")
    )
))]
mod native_callback;
#[cfg(all(windows, feature = "native-account"))]
mod native_profile;
#[cfg(test)]
mod native_session_flow;
#[cfg(all(
    windows,
    any(feature = "native-account", feature = "native-account-lab")
))]
mod native_windows_auth;
#[cfg(all(windows, feature = "native-account"))]
mod native_workspace;
#[cfg(all(
    windows,
    any(feature = "native-account", feature = "native-account-lab")
))]
mod official_web;
#[cfg(all(windows, feature = "native-account"))]
mod pet_window;
#[cfg(test)]
mod profile_store;
#[cfg(all(windows, feature = "native-account"))]
mod quick_window;
#[cfg(test)]
mod run_journal;
#[cfg(all(windows, feature = "native-account"))]
mod screen_view;
#[cfg(test)]
mod source_preview;
mod store;
#[cfg(test)]
mod transfer_consent;

#[cfg(all(windows, feature = "native-account-lab"))]
use lab_chat::LabChat;
#[cfg(all(windows, feature = "native-account"))]
use native_account::Account;
#[cfg(all(windows, feature = "native-account-lab"))]
use native_account_lab::LabAuth;
use rusqlite::Connection;
use serde::Serialize;
use std::sync::Mutex;
use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalSize, State, Url, WebviewWindow,
    WebviewWindowBuilder, WindowEvent, webview::NewWindowResponse,
};

#[cfg(any(not(windows), feature = "native-account-lab"))]
use tauri::{
    Emitter,
    menu::{Menu, MenuBuilder, MenuItemBuilder, SubmenuBuilder},
};

struct ShellStore(Mutex<Option<Connection>>);
struct LastNormal(Mutex<Option<store::Rect>>);

fn remember_geometry(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main")
        && let Some(rect) = capture(&win)
        && let Some(state) = app.try_state::<LastNormal>()
        && let Ok(mut last) = state.0.lock()
    {
        *last = Some(rect);
    }
}

fn flush_geometry(app: &AppHandle) {
    remember_geometry(app);
    let rect = app
        .try_state::<LastNormal>()
        .and_then(|s| s.0.lock().ok().and_then(|r| *r));
    if let Some(rect) = rect
        && let Some(state) = app.try_state::<ShellStore>()
        && let Ok(db) = state.0.lock()
        && let Some(db) = db.as_ref()
    {
        let _ = store::save(db, rect);
    }
}

#[derive(Serialize)]
struct DesktopVersion {
    version: &'static str,
    channel: &'static str,
    platform: &'static str,
    storage: &'static str,
}

fn bundled_or_development_origin(url: &Url, development: bool) -> bool {
    permits_origin(url, development, cfg!(target_os = "windows"))
}

fn permits_origin(url: &Url, development: bool, windows_protocol: bool) -> bool {
    if !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || !matches!(url.path(), "/" | "/index.html")
    {
        return false;
    }
    // useHttpsScheme is explicitly false. Other HTTP schemes/hosts use the network;
    // WKWebView serves the bundle on its own custom scheme, never tauri.localhost.
    let expected = if development {
        ("http", Some("127.0.0.1"), Some(1420))
    } else if windows_protocol {
        ("http", Some("tauri.localhost"), None)
    } else {
        ("tauri", Some("localhost"), None)
    };
    (url.scheme(), url.host_str(), url.port()) == expected
}

#[cfg(all(
    windows,
    any(feature = "native-account", feature = "native-account-lab")
))]
pub(crate) fn packaged_origin(window: &WebviewWindow) -> bool {
    !tauri::is_dev()
        && window
            .url()
            .is_ok_and(|url| permits_origin(&url, false, cfg!(windows)))
}

#[cfg(all(windows, feature = "native-account"))]
pub(crate) fn packaged_workspace_window(window: &WebviewWindow) -> bool {
    matches!(window.label(), "main" | menu_window::CODE) && packaged_origin(window)
}

#[cfg(all(windows, feature = "native-account-lab"))]
pub(crate) fn lab_main_window(window: &WebviewWindow) -> bool {
    window.label() == "main" && packaged_origin(window)
}

#[tauri::command]
fn desktop_version(
    window: WebviewWindow,
    store: State<'_, ShellStore>,
) -> Result<DesktopVersion, &'static str> {
    if !matches!(window.label(), "main" | "code-window")
        || !window
            .url()
            .is_ok_and(|u| bundled_or_development_origin(&u, tauri::is_dev()))
    {
        return Err("Unavailable in this window");
    }
    Ok(DesktopVersion {
        version: env!("CARGO_PKG_VERSION"),
        channel: if tauri::is_dev() {
            "development"
        } else {
            "preview"
        },
        platform: if cfg!(target_os = "macos") {
            "macos"
        } else if cfg!(target_os = "windows") {
            "windows"
        } else {
            "other"
        },
        storage: if store.0.lock().is_ok_and(|db| db.is_some()) {
            "ready"
        } else {
            "unavailable"
        },
    })
}

#[cfg(any(not(windows), feature = "native-account-lab"))]
fn menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let settings = MenuItemBuilder::with_id("desktop", "Settings…")
        .accelerator("CmdOrCtrl+Comma")
        .build(app)?;
    let back_key = if cfg!(target_os = "macos") {
        "Cmd+BracketLeft"
    } else {
        "Alt+Left"
    };
    let next_key = if cfg!(target_os = "macos") {
        "Cmd+BracketRight"
    } else {
        "Alt+Right"
    };
    let back = MenuItemBuilder::with_id("back", "Back")
        .accelerator(back_key)
        .build(app)?;
    let next = MenuItemBuilder::with_id("forward", "Forward")
        .accelerator(next_key)
        .build(app)?;
    let quit = MenuItemBuilder::with_id("app-quit", "Quit Genyxo Desktop");
    let quit = if cfg!(target_os = "macos") {
        quit.accelerator("Cmd+Q")
    } else {
        quit
    }
    .build(app)?;
    let app_menu = SubmenuBuilder::new(app, "Genyxo Desktop")
        .item(&settings)
        .separator()
        .item(&quit)
        .build()?;
    let edit = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;
    let nav = SubmenuBuilder::new(app, "Go")
        .items(&[&back, &next])
        .separator()
        .text("home", "Home")
        .build()?;
    let window = SubmenuBuilder::new(app, "Window")
        .minimize()
        .maximize()
        .separator()
        .close_window()
        .build()?;
    MenuBuilder::new(app)
        .items(&[&app_menu, &edit, &nav, &window])
        .build()
}

fn capture(window: &WebviewWindow) -> Option<store::Rect> {
    if window.is_maximized().ok()? || window.is_minimized().ok()? || window.is_fullscreen().ok()? {
        return None;
    }
    let p = window.outer_position().ok()?;
    let s = window.inner_size().ok()?;
    Some(store::Rect {
        x: p.x,
        y: p.y,
        w: s.width,
        h: s.height,
    })
}

fn restore(window: &WebviewWindow, saved: Option<store::Rect>) {
    let monitors = window.available_monitors().unwrap_or_default();
    // Store client size, but fit the entire decorated window within the available work area.
    let frame = window
        .outer_size()
        .ok()
        .zip(window.inner_size().ok())
        .map(|(a, b)| {
            (
                a.width.saturating_sub(b.width),
                a.height.saturating_sub(b.height),
            )
        })
        .unwrap_or((0, 0));
    if let Some(r) = saved.filter(|p| {
        monitors.iter().any(|monitor| {
            let a = monitor.work_area();
            store::Rect {
                w: p.w.saturating_add(frame.0),
                h: p.h.saturating_add(frame.1),
                ..*p
            }
            .fits(store::Rect {
                x: a.position.x,
                y: a.position.y,
                w: a.size.width,
                h: a.size.height,
            })
        })
    }) && window.set_size(PhysicalSize::new(r.w, r.h)).is_ok()
        && window.set_position(PhysicalPosition::new(r.x, r.y)).is_ok()
    {
        return;
    }
    if let Ok(Some(m)) = window.primary_monitor() {
        let a = m.work_area();
        if let Ok(s) = window.inner_size() {
            let _ = window.set_size(PhysicalSize::new(
                s.width.min(a.size.width.saturating_sub(frame.0)).max(1),
                s.height.min(a.size.height.saturating_sub(frame.1)).max(1),
            ));
        }
    }
    let _ = window.center();
}

pub(crate) fn open_main(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == "main")
        .ok_or(tauri::Error::WindowNotFound)?;
    let builder = WebviewWindowBuilder::from_config(app, config)?;
    #[cfg(windows)]
    let builder = builder.decorations(!menu_window::OWN_FRAME);
    let win = builder
        .enable_clipboard_access()
        .disable_drag_drop_handler()
        .on_navigation(|url| bundled_or_development_origin(url, tauri::is_dev()))
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build()?;
    let saved = app.try_state::<ShellStore>().and_then(|state| {
        let db = state.0.lock().ok()?;
        store::read(db.as_ref()?).ok().flatten()
    });
    restore(&win, saved);
    if let Some(state) = app.try_state::<LastNormal>()
        && let Ok(mut last) = state.0.lock()
    {
        *last = capture(&win);
    }
    let handle = app.clone();
    win.on_window_event(move |evt| match evt {
        WindowEvent::Resized(_) | WindowEvent::Moved(_) => remember_geometry(&handle),
        WindowEvent::CloseRequested { .. } => flush_geometry(&handle),
        _ => {}
    });
    #[cfg(all(windows, feature = "native-account"))]
    if desktop_prefs::hidden_start(app) && !desktop_prefs::started(app) {
        return Ok(win);
    }
    win.maximize()?;
    win.show()?;
    #[cfg(all(windows, feature = "native-account"))]
    desktop_prefs::seen(app);
    Ok(win)
}

pub(crate) fn leave(app: &AppHandle) {
    flush_geometry(app);
    #[cfg(all(windows, feature = "native-account-lab"))]
    if let Some(lab) = app.try_state::<LabAuth>() {
        lab.close();
    }
    #[cfg(all(windows, feature = "native-account"))]
    if let Some(account) = app.try_state::<Account>() {
        account.close();
    }
    #[cfg(all(windows, feature = "native-account"))]
    if let Some(code) = app.try_state::<code_workspace::CodeState>() {
        code.close();
    }
    #[cfg(all(windows, feature = "native-account"))]
    if let Some(terminals) = app.try_state::<code_terminal::Terminals>() {
        terminals.close_all();
    }
}

fn main() {
    #[cfg(all(windows, feature = "native-account"))]
    {
        desktop_prefs::wait_for_previous();
        if !desktop_prefs::only_one() {
            return;
        }
    }
    let builder = tauri::Builder::default();
    #[cfg(all(windows, feature = "native-account"))]
    let builder = builder
        .on_window_event(code_terminal::on_window_event)
        .on_window_event(desktop_prefs::on_window_event)
        .on_window_event(pet_window::on_window_event);
    // Windows product uses the hamburger. Keep the OS menu on the lab's separate renderer.
    #[cfg(any(not(windows), feature = "native-account-lab"))]
    let builder = builder.menu(menu).on_menu_event(|app, event| {
        let id = event.id().as_ref();
        if id == "app-quit" {
            flush_geometry(app);
            app.exit(0);
            return;
        }
        if matches!(id, "home" | "desktop" | "back" | "forward")
            && let Some(win) = app.get_webview_window("main")
            && win.is_focused().unwrap_or(false)
        {
            let _ = win.emit_to("main", "desktop:navigate", id);
        }
    });
    let builder = builder.setup(|app| {
        #[cfg(windows)]
        app.add_capability(include_str!("../product-capabilities/windows-menu.json"))?;
        #[cfg(all(windows, not(feature = "native-account-lab")))]
        {
            app.add_capability(include_str!(
                "../product-capabilities/windows-manual-terminal.json"
            ))?;
            app.add_capability(include_str!(
                "../product-capabilities/windows-move-preview-source.json"
            ))?;
            app.add_capability(include_str!(
                "../product-capabilities/windows-move-preview-target.json"
            ))?;
            app.manage(menu_preview_move::PreviewSlot::default());
        }
        let db = app.path().app_local_data_dir().ok().and_then(|dir| {
            std::fs::create_dir_all(&dir).ok()?;
            store::open(&dir.join("shell-v1.sqlite3"))
        });
        app.manage(LastNormal(Mutex::new(None)));
        app.manage(ShellStore(Mutex::new(db)));
        #[cfg(all(windows, feature = "native-account"))]
        {
            app.manage(Account::from_environment());
            app.manage(native_workspace::Turns::default());
            app.manage(code_workspace::CodeState::default());
            app.manage(code_terminal::Terminals::default());
            app.manage(app_update::Updates::default());
            app.manage(pet_window::Pet::default());
            app.manage(quick_window::Quick::default());
            desktop_prefs::prepare(app.handle());
            app.handle()
                .plugin(tauri_plugin_updater::Builder::new().build())?;
            app.handle().plugin(tauri_plugin_notification::init())?;
            app.add_capability(include_str!(
                "../product-capabilities/windows-native-account.json"
            ))?;
            app.add_capability(include_str!(
                "../product-capabilities/windows-second-window.json"
            ))?;
            app.add_capability(include_str!("../product-capabilities/windows-pet.json"))?;
            app.add_capability(include_str!("../product-capabilities/windows-quick.json"))?;
        }
        #[cfg(all(windows, feature = "native-account-lab"))]
        {
            app.manage(LabAuth::from_environment());
            app.manage(LabChat::default());
            app.add_capability(include_str!("../lab-capabilities/windows-native-lab.json"))?;
        }
        open_main(app.handle())?;
        #[cfg(all(windows, feature = "native-account"))]
        desktop_prefs::begin(app.handle());
        Ok(())
    });
    builder
        .invoke_handler(tauri::generate_handler![
            desktop_version,
            #[cfg(windows)]
            menu_window::desktop_menu_window,
            #[cfg(windows)]
            menu_window::desktop_window_state,
            #[cfg(windows)]
            menu_folder::desktop_menu_pick_folder,
            #[cfg(all(windows, not(feature = "native-account-lab")))]
            menu_terminal::desktop_menu_open_terminal,
            #[cfg(all(windows, not(feature = "native-account-lab")))]
            menu_preview_move::desktop_menu_move_preview,
            #[cfg(all(windows, not(feature = "native-account-lab")))]
            menu_preview_move::desktop_menu_receive_preview,
            #[cfg(all(windows, not(feature = "native-account-lab")))]
            menu_preview_move::desktop_menu_confirm_preview,
            #[cfg(all(windows, feature = "native-account"))]
            native_account::desktop_account_status,
            #[cfg(all(windows, feature = "native-account"))]
            native_account::desktop_account_begin,
            #[cfg(all(windows, feature = "native-account"))]
            native_account::desktop_account_cancel,
            #[cfg(all(windows, feature = "native-account"))]
            native_account::desktop_account_logout,
            #[cfg(all(windows, feature = "native-account"))]
            native_profile::desktop_account_profile,
            #[cfg(all(windows, feature = "native-account"))]
            native_profile::desktop_account_usage,
            #[cfg(all(windows, feature = "native-account"))]
            native_profile::desktop_account_name_state,
            #[cfg(all(windows, feature = "native-account"))]
            native_profile::desktop_account_save_name,
            #[cfg(all(windows, feature = "native-account"))]
            native_workspace::desktop_workspace_call,
            #[cfg(all(windows, feature = "native-account"))]
            native_workspace::desktop_workspace_stream,
            #[cfg(all(windows, feature = "native-account"))]
            native_workspace::desktop_workspace_stop,
            #[cfg(all(windows, feature = "native-account"))]
            native_workspace::desktop_workspace_image,
            #[cfg(all(windows, feature = "native-account"))]
            native_workspace::desktop_open_link,
            #[cfg(all(windows, feature = "native-account"))]
            native_workspace::desktop_notify,
            #[cfg(all(windows, feature = "native-account"))]
            code_workspace::desktop_code_projects,
            #[cfg(all(windows, feature = "native-account"))]
            code_workspace::desktop_code_open,
            #[cfg(all(windows, feature = "native-account"))]
            code_workspace::desktop_code_forget,
            #[cfg(all(windows, feature = "native-account"))]
            code_workspace::desktop_code_reveal,
            #[cfg(all(windows, feature = "native-account"))]
            code_workspace::desktop_code_trust,
            #[cfg(all(windows, feature = "native-account"))]
            code_workspace::desktop_code_status,
            #[cfg(all(windows, feature = "native-account"))]
            code_workspace::desktop_code_mode,
            #[cfg(all(windows, feature = "native-account"))]
            code_workspace::desktop_code_branches,
            #[cfg(all(windows, feature = "native-account"))]
            code_workspace::desktop_code_switch,
            #[cfg(all(windows, feature = "native-account"))]
            code_workspace::desktop_code_worktree,
            #[cfg(all(windows, feature = "native-account"))]
            code_workspace::desktop_code_files,
            #[cfg(all(windows, feature = "native-account"))]
            code_workspace::desktop_code_hosts,
            #[cfg(all(windows, feature = "native-account"))]
            code_workspace::desktop_code_site,
            #[cfg(all(windows, feature = "native-account"))]
            code_workspace::desktop_code_ssh_config,
            #[cfg(all(windows, feature = "native-account"))]
            code_workspace::desktop_code_folders,
            #[cfg(all(windows, feature = "native-account"))]
            code_workspace::desktop_code_connect,
            #[cfg(all(windows, feature = "native-account"))]
            code_workspace::desktop_code_diff,
            #[cfg(all(windows, feature = "native-account"))]
            code_workspace::desktop_code_list,
            #[cfg(all(windows, feature = "native-account"))]
            code_workspace::desktop_code_read,
            #[cfg(all(windows, feature = "native-account"))]
            code_workspace::desktop_code_search,
            #[cfg(all(windows, feature = "native-account"))]
            code_workspace::desktop_code_write,
            #[cfg(all(windows, feature = "native-account"))]
            code_workspace::desktop_code_remove,
            #[cfg(all(windows, feature = "native-account"))]
            code_workspace::desktop_code_run,
            #[cfg(all(windows, feature = "native-account"))]
            code_workspace::desktop_code_cancel,
            #[cfg(all(windows, feature = "native-account"))]
            code_documents::desktop_code_documents,
            #[cfg(all(windows, feature = "native-account"))]
            code_documents::desktop_code_document,
            #[cfg(all(windows, feature = "native-account"))]
            code_review::desktop_code_review,
            #[cfg(all(windows, feature = "native-account"))]
            code_review::desktop_code_pull,
            #[cfg(all(windows, feature = "native-account"))]
            code_review::desktop_code_pull_create,
            #[cfg(all(windows, feature = "native-account"))]
            code_tasks::desktop_code_tasks,
            #[cfg(all(windows, feature = "native-account"))]
            code_tasks::desktop_code_tasks_clear,
            #[cfg(all(windows, feature = "native-account"))]
            code_tasks::desktop_code_task_start,
            #[cfg(all(windows, feature = "native-account"))]
            code_tasks::desktop_code_task_output,
            #[cfg(all(windows, feature = "native-account"))]
            code_tasks::desktop_code_task_stop,
            #[cfg(all(windows, feature = "native-account"))]
            code_terminal::desktop_code_terminal_open,
            #[cfg(all(windows, feature = "native-account"))]
            code_terminal::desktop_code_terminal_write,
            #[cfg(all(windows, feature = "native-account"))]
            code_terminal::desktop_code_terminal_resize,
            #[cfg(all(windows, feature = "native-account"))]
            code_terminal::desktop_code_terminal_ack,
            #[cfg(all(windows, feature = "native-account"))]
            code_terminal::desktop_code_terminal_busy,
            #[cfg(all(windows, feature = "native-account"))]
            code_terminal::desktop_code_terminal_close,
            #[cfg(all(windows, feature = "native-account"))]
            font_files::desktop_font,
            #[cfg(all(windows, feature = "native-account"))]
            screen_view::desktop_screen_sources,
            #[cfg(all(windows, feature = "native-account"))]
            screen_view::desktop_screen_picture,
            #[cfg(all(windows, feature = "native-account"))]
            pet_window::desktop_pet_show,
            #[cfg(all(windows, feature = "native-account"))]
            pet_window::desktop_pet_zones,
            #[cfg(all(windows, feature = "native-account"))]
            pet_window::desktop_pet_typing,
            #[cfg(all(windows, feature = "native-account"))]
            pet_window::desktop_pet_home,
            #[cfg(all(windows, feature = "native-account"))]
            desktop_prefs::desktop_prefs,
            #[cfg(all(windows, feature = "native-account"))]
            desktop_prefs::desktop_prefs_save,
            #[cfg(all(windows, feature = "native-account"))]
            desktop_prefs::desktop_prefs_folder,
            #[cfg(all(windows, feature = "native-account"))]
            desktop_prefs::desktop_busy,
            #[cfg(all(windows, feature = "native-account"))]
            desktop_prefs::desktop_flash,
            #[cfg(all(windows, feature = "native-account"))]
            desktop_prefs::desktop_save_file,
            #[cfg(all(windows, feature = "native-account"))]
            desktop_prefs::desktop_storage,
            #[cfg(all(windows, feature = "native-account"))]
            desktop_prefs::desktop_storage_clear,
            #[cfg(all(windows, feature = "native-account"))]
            desktop_prefs::desktop_storage_open,
            #[cfg(all(windows, feature = "native-account"))]
            desktop_prefs::desktop_restart,
            #[cfg(all(windows, feature = "native-account"))]
            quick_window::desktop_quick_state,
            #[cfg(all(windows, feature = "native-account"))]
            quick_window::desktop_quick_hide,
            #[cfg(all(windows, feature = "native-account"))]
            quick_window::desktop_quick_edit,
            #[cfg(all(windows, feature = "native-account"))]
            quick_window::desktop_quick_type,
            #[cfg(all(windows, feature = "native-account"))]
            quick_window::desktop_quick_send,
            #[cfg(all(windows, feature = "native-account"))]
            quick_window::desktop_quick_take,
            #[cfg(all(windows, feature = "native-account"))]
            code_workspace::desktop_code_worktrees,
            #[cfg(all(windows, feature = "native-account"))]
            code_workspace::desktop_code_worktree_remove,
            #[cfg(all(windows, feature = "native-account"))]
            code_workspace::desktop_code_move,
            #[cfg(all(windows, feature = "native-account"))]
            app_update::desktop_update_status,
            #[cfg(all(windows, feature = "native-account"))]
            app_update::desktop_update_check,
            #[cfg(all(windows, feature = "native-account"))]
            app_update::desktop_update_download,
            #[cfg(all(windows, feature = "native-account"))]
            app_update::desktop_update_restart,
            #[cfg(all(windows, feature = "native-account-lab"))]
            native_account_lab::desktop_lab_auth_status,
            #[cfg(all(windows, feature = "native-account-lab"))]
            native_account_lab::desktop_lab_auth_begin,
            #[cfg(all(windows, feature = "native-account-lab"))]
            native_account_lab::desktop_lab_auth_logout,
            #[cfg(all(windows, feature = "native-account-lab"))]
            lab_chat::lab_chat_start,
            #[cfg(all(windows, feature = "native-account-lab"))]
            lab_chat::lab_chat_stop,
        ])
        .build(tauri::generate_context!())
        .expect("failed to start the local desktop shell")
        .run(|app, evt| {
            if matches!(evt, tauri::RunEvent::ExitRequested { .. }) {
                leave(app);
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn each_platform_allows_only_its_packaged_origin() {
        for (windows, accepted) in [
            (true, "http://tauri.localhost/index.html#home"),
            (false, "tauri://localhost/"),
        ] {
            assert!(permits_origin(
                &Url::parse(accepted).unwrap(),
                false,
                windows
            ));
            let other = if windows {
                "tauri://localhost/"
            } else {
                "http://tauri.localhost/"
            };
            assert!(!permits_origin(&Url::parse(other).unwrap(), false, windows));
            for url in [
                "https://tauri.localhost/",
                "http://tauri.localhost:8080/",
                "tauri://localhost/remote",
                "http://tauri.localhost/?next=x",
                "http://user@tauri.localhost/",
                "https://example.org/",
                "file:///C:/",
                "http://127.0.0.1:1420/",
            ] {
                assert!(
                    !permits_origin(&Url::parse(url).unwrap(), false, windows),
                    "{url}"
                );
            }
            assert!(!permits_origin(
                &Url::parse(accepted).unwrap(),
                true,
                windows
            ));
            assert!(permits_origin(
                &Url::parse("http://127.0.0.1:1420/").unwrap(),
                true,
                windows
            ));
        }
    }
}
