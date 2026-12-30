#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(product)]
mod app_update;
#[cfg(product)]
mod browser_link;
#[cfg(product)]
mod browser_rules;
#[cfg(product)]
mod browser_view;
#[cfg(product)]
mod code_documents;
#[cfg(product)]
mod code_remote;
#[cfg(product)]
mod code_review;
#[cfg(product)]
mod code_tasks;
#[cfg(product)]
mod code_terminal;
#[cfg(product)]
mod code_workspace;
#[cfg(product)]
mod computer_sound;
#[cfg(product)]
mod desktop_prefs;
#[cfg(product)]
mod desktop_tray;
#[cfg(test)]
mod execution_gate;
#[cfg(product)]
mod file_index;
#[cfg(product)]
mod file_text;
#[cfg(product)]
mod font_files;
#[cfg(all(windows, feature = "native-account-lab"))]
mod lab_chat;
#[cfg(product)]
mod menu_bar;
#[cfg(desk)]
mod menu_folder;
#[cfg(menus)]
mod menu_preview_move;
#[cfg(menus)]
mod menu_terminal;
#[cfg(desk)]
mod menu_window;
#[cfg(product)]
mod native_account;
#[cfg(all(windows, feature = "native-account-lab"))]
mod native_account_lab;
#[cfg(any(test, signed_in))]
mod native_callback;
#[cfg(product)]
mod native_profile;
#[cfg(test)]
mod native_session_flow;
#[cfg(signed_in)]
mod native_windows_auth;
#[cfg(product)]
mod native_workspace;
#[cfg(signed_in)]
mod official_web;
#[cfg(windows)]
#[path = "windows/mod.rs"]
mod os;
#[cfg(target_os = "macos")]
#[path = "macos/mod.rs"]
mod os;
#[cfg(product)]
mod pet_hands;
#[cfg(product)]
mod pet_record;
#[cfg(product)]
mod pet_window;
#[cfg(test)]
mod profile_store;
#[cfg(product)]
mod quick_window;
#[cfg(test)]
mod run_journal;
#[cfg(product)]
mod screen_view;
#[cfg(test)]
mod source_preview;
mod store;
#[cfg(test)]
mod transfer_consent;

#[cfg(all(windows, feature = "native-account-lab"))]
use lab_chat::LabChat;
#[cfg(product)]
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

#[cfg(old_menu)]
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

#[cfg(signed_in)]
pub(crate) fn packaged_origin(window: &WebviewWindow) -> bool {
    !tauri::is_dev()
        && window
            .url()
            .is_ok_and(|url| permits_origin(&url, false, cfg!(windows)))
}

#[cfg(product)]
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

#[cfg(old_menu)]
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
    let quit = MenuItemBuilder::with_id("app-quit", "Quit Genyxo");
    let quit = if cfg!(target_os = "macos") {
        quit.accelerator("Cmd+Q")
    } else {
        quit
    }
    .build(app)?;
    let app_menu = SubmenuBuilder::new(app, "Genyxo")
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
    #[cfg(desk)]
    let builder = builder.decorations(!menu_window::OWN_FRAME);
    #[cfg(target_os = "macos")]
    let builder = os::frame::native(builder);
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
        #[cfg(product)]
        WindowEvent::Destroyed => browser_view::close_all(&handle),
        _ => {}
    });
    #[cfg(product)]
    if desktop_prefs::hidden_start(app) && !desktop_prefs::started(app) {
        return Ok(win);
    }
    win.maximize()?;
    win.show()?;
    #[cfg(product)]
    desktop_prefs::seen(app);
    Ok(win)
}

pub(crate) fn leave(app: &AppHandle) {
    flush_geometry(app);
    #[cfg(all(windows, feature = "native-account-lab"))]
    if let Some(lab) = app.try_state::<LabAuth>() {
        lab.close();
    }
    #[cfg(product)]
    if let Some(account) = app.try_state::<Account>() {
        account.close();
    }
    #[cfg(product)]
    if let Some(code) = app.try_state::<code_workspace::CodeState>() {
        code.close();
    }
    #[cfg(product)]
    if let Some(terminals) = app.try_state::<code_terminal::Terminals>() {
        terminals.close_all();
    }
    #[cfg(product)]
    {
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || browser_view::close_all(&handle));
    }
}

fn main() {
    #[cfg(product)]
    {
        if file_text::child() || browser_link::host() {
            return;
        }
        os::startup::wait_for_previous();
        if !os::startup::only_one() {
            return;
        }
    }
    let context = tauri::generate_context!();
    #[cfg(product)]
    os::taskbar::name(&context.config().identifier);
    #[cfg(all(windows, product))]
    let context = {
        let mut context = context;
        context.set_default_window_icon(Some(os::icon::window()));
        context
    };
    let builder = tauri::Builder::default();
    #[cfg(product)]
    let builder = builder
        .on_window_event(code_terminal::on_window_event)
        .on_window_event(desktop_prefs::on_window_event)
        .on_window_event(pet_window::on_window_event);
    // Windows product uses the hamburger. Keep the OS menu on the lab's separate renderer.
    #[cfg(all(target_os = "macos", product))]
    let builder = os::frame::with_menu(builder);
    #[cfg(old_menu)]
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
        #[cfg(desk)]
        app.add_capability(include_str!("../product-capabilities/windows-menu.json"))?;
        #[cfg(menus)]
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
        #[cfg(product)]
        {
            app.manage(Account::from_environment());
            app.manage(native_workspace::Turns::default());
            app.manage(code_workspace::CodeState::default());
            app.manage(file_index::FileIndex::default());
            app.manage(computer_sound::Sound::default());
            app.manage(code_terminal::Terminals::default());
            app.manage(app_update::Updates::default());
            app.manage(browser_view::Browser::default());
            app.manage(browser_link::Links::default());
            app.manage(pet_window::Pet::default());
            app.manage(quick_window::Quick::default());
            app.manage(desktop_tray::Tray::default());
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
        #[cfg(product)]
        {
            desktop_prefs::begin(app.handle());
            browser_link::begin(app.handle());
        }
        Ok(())
    });
    builder
        .invoke_handler(tauri::generate_handler![
            desktop_version,
            #[cfg(desk)]
            menu_window::desktop_menu_window,
            #[cfg(desk)]
            menu_window::desktop_window_state,
            #[cfg(desk)]
            menu_folder::desktop_menu_pick_folder,
            #[cfg(menus)]
            menu_terminal::desktop_menu_open_terminal,
            #[cfg(menus)]
            menu_preview_move::desktop_menu_move_preview,
            #[cfg(menus)]
            menu_preview_move::desktop_menu_receive_preview,
            #[cfg(menus)]
            menu_preview_move::desktop_menu_confirm_preview,
            #[cfg(product)]
            menu_bar::desktop_menu_bar,
            #[cfg(product)]
            native_account::desktop_account_status,
            #[cfg(product)]
            native_account::desktop_account_begin,
            #[cfg(product)]
            native_account::desktop_account_cancel,
            #[cfg(product)]
            native_account::desktop_account_logout,
            #[cfg(product)]
            native_profile::desktop_account_profile,
            #[cfg(product)]
            native_profile::desktop_account_usage,
            #[cfg(product)]
            native_profile::desktop_account_name_state,
            #[cfg(product)]
            native_profile::desktop_account_save_name,
            #[cfg(product)]
            native_workspace::desktop_workspace_call,
            #[cfg(product)]
            native_workspace::desktop_workspace_stream,
            #[cfg(product)]
            native_workspace::desktop_workspace_stop,
            #[cfg(product)]
            native_workspace::desktop_workspace_image,
            #[cfg(product)]
            native_workspace::desktop_open_link,
            #[cfg(product)]
            native_workspace::desktop_notify,
            #[cfg(product)]
            browser_view::desktop_browser_open,
            #[cfg(product)]
            browser_view::desktop_browser_close,
            #[cfg(product)]
            browser_view::desktop_browser_place,
            #[cfg(product)]
            browser_view::desktop_browser_go,
            #[cfg(product)]
            browser_view::desktop_browser_picture,
            #[cfg(product)]
            browser_view::desktop_browser_find,
            #[cfg(product)]
            browser_view::desktop_browser_look,
            #[cfg(product)]
            browser_view::desktop_browser_show,
            #[cfg(product)]
            browser_view::desktop_browser_hear,
            #[cfg(product)]
            browser_view::desktop_browser_act,
            #[cfg(product)]
            browser_view::desktop_browser_site,
            #[cfg(product)]
            browser_view::desktop_browser_forget,
            #[cfg(product)]
            browser_view::desktop_browser_downloads,
            #[cfg(product)]
            browser_view::desktop_browser_folder,
            #[cfg(product)]
            browser_view::desktop_browser_permit,
            #[cfg(product)]
            browser_view::desktop_browser_trust,
            #[cfg(product)]
            browser_view::desktop_browser_file,
            #[cfg(product)]
            browser_view::desktop_browser_window,
            #[cfg(product)]
            browser_view::desktop_browser_mark,
            #[cfg(product)]
            browser_link::desktop_browser_chrome,
            #[cfg(product)]
            browser_link::desktop_browser_reach,
            #[cfg(product)]
            browser_link::desktop_browser_hold,
            #[cfg(product)]
            code_workspace::desktop_code_projects,
            #[cfg(product)]
            code_workspace::desktop_code_open,
            #[cfg(product)]
            code_workspace::desktop_code_forget,
            #[cfg(product)]
            code_workspace::desktop_code_reveal,
            #[cfg(product)]
            code_workspace::desktop_code_trust,
            #[cfg(product)]
            code_workspace::desktop_code_permit,
            #[cfg(product)]
            code_workspace::desktop_code_status,
            #[cfg(product)]
            code_workspace::desktop_code_mode,
            #[cfg(product)]
            code_workspace::desktop_code_branches,
            #[cfg(product)]
            code_workspace::desktop_code_switch,
            #[cfg(product)]
            code_workspace::desktop_code_worktree,
            #[cfg(product)]
            code_workspace::desktop_code_files,
            #[cfg(product)]
            code_workspace::desktop_code_hosts,
            #[cfg(product)]
            code_workspace::desktop_code_site,
            #[cfg(product)]
            code_workspace::desktop_code_ssh_config,
            #[cfg(product)]
            code_workspace::desktop_code_folders,
            #[cfg(product)]
            code_workspace::desktop_code_connect,
            #[cfg(product)]
            code_workspace::desktop_code_diff,
            #[cfg(product)]
            code_workspace::desktop_code_list,
            #[cfg(product)]
            code_workspace::desktop_code_read,
            #[cfg(product)]
            code_workspace::desktop_code_search,
            #[cfg(product)]
            code_workspace::desktop_code_write,
            #[cfg(product)]
            code_workspace::desktop_code_remove,
            #[cfg(product)]
            code_workspace::desktop_code_run,
            #[cfg(product)]
            code_workspace::desktop_code_cancel,
            #[cfg(product)]
            code_documents::desktop_code_documents,
            #[cfg(product)]
            computer_sound::desktop_sound_start,
            #[cfg(product)]
            computer_sound::desktop_sound_read,
            #[cfg(product)]
            computer_sound::desktop_sound_stop,
            #[cfg(product)]
            file_index::desktop_files_state,
            #[cfg(product)]
            file_index::desktop_files_add,
            #[cfg(product)]
            file_index::desktop_files_remove,
            #[cfg(product)]
            file_index::desktop_files_refresh,
            #[cfg(product)]
            file_index::desktop_files_find,
            #[cfg(product)]
            file_index::desktop_files_open,
            #[cfg(product)]
            code_documents::desktop_code_document,
            #[cfg(product)]
            code_review::desktop_code_review,
            #[cfg(product)]
            code_review::desktop_code_pull,
            #[cfg(product)]
            code_review::desktop_code_pull_create,
            #[cfg(product)]
            code_tasks::desktop_code_tasks,
            #[cfg(product)]
            code_tasks::desktop_code_tasks_clear,
            #[cfg(product)]
            code_tasks::desktop_code_task_start,
            #[cfg(product)]
            code_tasks::desktop_code_task_output,
            #[cfg(product)]
            code_tasks::desktop_code_task_stop,
            #[cfg(product)]
            code_terminal::desktop_code_terminal_open,
            #[cfg(product)]
            code_terminal::desktop_code_terminal_write,
            #[cfg(product)]
            code_terminal::desktop_code_terminal_resize,
            #[cfg(product)]
            code_terminal::desktop_code_terminal_ack,
            #[cfg(product)]
            code_terminal::desktop_code_terminal_busy,
            #[cfg(product)]
            code_terminal::desktop_code_terminal_close,
            #[cfg(product)]
            font_files::desktop_font,
            #[cfg(product)]
            screen_view::desktop_screen_sources,
            #[cfg(product)]
            screen_view::desktop_screen_picture,
            #[cfg(product)]
            pet_window::desktop_pet_show,
            #[cfg(product)]
            pet_window::desktop_pet_zones,
            #[cfg(product)]
            pet_window::desktop_pet_typing,
            #[cfg(product)]
            pet_window::desktop_pet_home,
            #[cfg(product)]
            pet_hands::desktop_hands_allowed,
            #[cfg(product)]
            pet_hands::desktop_hands_allow,
            #[cfg(product)]
            pet_hands::desktop_hands_begin,
            #[cfg(product)]
            pet_hands::desktop_hands_hold,
            #[cfg(product)]
            pet_hands::desktop_hands_end,
            #[cfg(product)]
            pet_hands::desktop_hands_look,
            #[cfg(product)]
            pet_hands::desktop_hands_picture,
            #[cfg(product)]
            pet_hands::desktop_hands_act,
            #[cfg(product)]
            pet_hands::desktop_hands_clicked,
            #[cfg(product)]
            pet_hands::desktop_hands_calm,
            #[cfg(product)]
            pet_record::desktop_record_begin,
            #[cfg(product)]
            pet_record::desktop_record_notes,
            #[cfg(product)]
            pet_record::desktop_record_end,
            #[cfg(product)]
            pet_hands::desktop_hands_places,
            #[cfg(product)]
            pet_hands::desktop_hands_only,
            #[cfg(product)]
            desktop_prefs::desktop_prefs,
            #[cfg(product)]
            desktop_prefs::desktop_prefs_save,
            #[cfg(product)]
            desktop_prefs::desktop_prefs_folder,
            #[cfg(product)]
            desktop_prefs::desktop_busy,
            #[cfg(product)]
            desktop_prefs::desktop_flash,
            #[cfg(product)]
            desktop_tray::desktop_face,
            #[cfg(product)]
            desktop_tray::desktop_leave,
            #[cfg(product)]
            desktop_prefs::desktop_save_file,
            #[cfg(product)]
            desktop_prefs::desktop_storage,
            #[cfg(product)]
            desktop_prefs::desktop_storage_clear,
            #[cfg(product)]
            desktop_prefs::desktop_storage_open,
            #[cfg(product)]
            desktop_prefs::desktop_restart,
            #[cfg(product)]
            quick_window::desktop_quick_state,
            #[cfg(product)]
            quick_window::desktop_quick_hide,
            #[cfg(product)]
            quick_window::desktop_quick_edit,
            #[cfg(product)]
            quick_window::desktop_quick_type,
            #[cfg(product)]
            quick_window::desktop_quick_send,
            #[cfg(product)]
            quick_window::desktop_quick_selection,
            #[cfg(product)]
            quick_window::desktop_quick_replace,
            #[cfg(product)]
            quick_window::desktop_quick_take,
            #[cfg(product)]
            code_workspace::desktop_code_worktrees,
            #[cfg(product)]
            code_workspace::desktop_code_worktree_remove,
            #[cfg(product)]
            code_workspace::desktop_code_move,
            #[cfg(product)]
            app_update::desktop_update_status,
            #[cfg(product)]
            app_update::desktop_update_check,
            #[cfg(product)]
            app_update::desktop_update_download,
            #[cfg(product)]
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
        .build(context)
        .expect("failed to start the local desktop shell")
        .run(|app, evt| {
            #[cfg(all(target_os = "macos", product))]
            if let tauri::RunEvent::Reopen { .. } = evt {
                desktop_prefs::show_main(app);
            }
            if matches!(evt, tauri::RunEvent::ExitRequested { .. })
                || (cfg!(target_os = "macos") && matches!(evt, tauri::RunEvent::Exit))
            {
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
