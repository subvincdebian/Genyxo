#[cfg(product)]
use crate::{
    menu_bar::{Bar, Row},
    menu_window::CODE,
};
#[cfg(product)]
use tauri::{
    AppHandle, Builder, Emitter, Manager, WebviewWindow,
    menu::{Menu, MenuItem, MenuItemBuilder, PredefinedMenuItem, Submenu},
};
use tauri::{LogicalPosition, TitleBarStyle, WebviewWindowBuilder, Wry};

type Building<'a> = WebviewWindowBuilder<'a, Wry, tauri::AppHandle>;

pub(crate) fn native(builder: Building<'_>) -> Building<'_> {
    builder
        .title_bar_style(TitleBarStyle::Overlay)
        .hidden_title(true)
        .traffic_light_position(LogicalPosition::new(18.0, 24.0))
}

#[cfg(product)]
const EVENT: &str = "bar:";

#[cfg(product)]
fn row(app: &AppHandle, row: &Row) -> tauri::Result<MenuItem<Wry>> {
    let id = format!("{EVENT}{}", row.id);
    let build = |keys: Option<&str>| {
        let item = MenuItemBuilder::with_id(&id, &row.title);
        match keys {
            Some(keys) => item.accelerator(keys),
            None => item,
        }
        .build(app)
    };
    let keys = (!row.keys.is_empty()).then_some(row.keys.as_str());
    build(keys).or_else(|_| build(None))
}

#[cfg(product)]
fn genyxo(app: &AppHandle, rows: &[Row], words: &[&str]) -> tauri::Result<Submenu<Wry>> {
    let word = |index: usize| words.get(index).copied();
    let menu = Submenu::new(app, "Genyxo", true)?;
    let line = || PredefinedMenuItem::separator(app);
    for item in rows {
        menu.append(&row(app, item)?)?;
    }
    if !rows.is_empty() {
        menu.append(&line()?)?;
    }
    menu.append(&PredefinedMenuItem::services(app, word(0))?)?;
    menu.append(&line()?)?;
    menu.append(&PredefinedMenuItem::hide(app, word(1))?)?;
    menu.append(&PredefinedMenuItem::hide_others(app, word(2))?)?;
    menu.append(&PredefinedMenuItem::show_all(app, word(3))?)?;
    menu.append(&line()?)?;
    let quit = MenuItemBuilder::with_id(format!("{EVENT}exit"), word(4).unwrap_or("Quit Genyxo"))
        .accelerator("Cmd+Q")
        .build(app)?;
    menu.append(&quit)?;
    Ok(menu)
}

#[cfg(product)]
fn edit(app: &AppHandle, id: &str, title: Option<&str>) -> Option<PredefinedMenuItem<Wry>> {
    match id {
        "undo" => PredefinedMenuItem::undo(app, title),
        "redo" => PredefinedMenuItem::redo(app, title),
        "cut" => PredefinedMenuItem::cut(app, title),
        "copy" => PredefinedMenuItem::copy(app, title),
        "paste" => PredefinedMenuItem::paste(app, title),
        "select-all" => PredefinedMenuItem::select_all(app, title),
        _ => return None,
    }
    .ok()
}

#[cfg(product)]
fn first(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let editing = Submenu::new(app, "Edit", true)?;
    for id in ["undo", "redo", "cut", "copy", "paste", "select-all"] {
        if let Some(item) = edit(app, id, None) {
            editing.append(&item)?;
        }
    }
    Menu::with_items(app, &[&genyxo(app, &[], &[])?, &editing])
}

#[cfg(product)]
pub(crate) fn fill(window: &WebviewWindow, bar: &Bar) -> tauri::Result<()> {
    let app = window.app_handle();
    let words: Vec<&str> = bar.words.iter().map(String::as_str).collect();
    let menu = Menu::with_items(app, &[&genyxo(app, &bar.app, &words)?])?;
    let mut windows = None;
    for group in &bar.groups {
        let part = Submenu::new(app, &group.title, true)?;
        if group.id == "window" {
            part.append(&PredefinedMenuItem::minimize(app, words.get(5).copied())?)?;
            part.append(&PredefinedMenuItem::maximize(app, words.get(6).copied())?)?;
            part.append(&PredefinedMenuItem::separator(app)?)?;
            windows = Some(part.clone());
        }
        for item in &group.rows {
            match item {
                None => part.append(&PredefinedMenuItem::separator(app)?)?,
                Some(item) => match edit(app, &item.id, Some(&item.title)) {
                    Some(usual) => part.append(&usual)?,
                    None => part.append(&row(app, item)?)?,
                },
            }
        }
        menu.append(&part)?;
    }
    app.set_menu(menu)?;
    if let Some(windows) = windows {
        windows.set_as_windows_menu_for_nsapp()?;
    }
    Ok(())
}

#[cfg(product)]
fn chosen(app: &AppHandle, id: &str) {
    if id == "exit" {
        crate::code_terminal::quit(app);
        return;
    }
    let label = [CODE, "main"]
        .into_iter()
        .find(|label| {
            app.get_webview_window(label)
                .is_some_and(|window| window.is_focused().unwrap_or(false))
        })
        .unwrap_or_else(|| {
            crate::desktop_prefs::show_main(app);
            "main"
        });
    let _ = app.emit_to(label, "desktop:menu", id);
}

#[cfg(product)]
pub(crate) fn with_menu(builder: Builder<Wry>) -> Builder<Wry> {
    builder.menu(first).on_menu_event(|app, event| {
        if let Some(id) = event.id().as_ref().strip_prefix(EVENT) {
            chosen(app, id);
        }
    })
}
