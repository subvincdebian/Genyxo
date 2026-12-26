use block2::RcBlock;
use objc2::{MainThreadMarker, rc::Retained};
use objc2_app_kit::{
    NSAlert, NSAlertFirstButtonReturn, NSAlertStyle, NSModalResponse, NSModalResponseOK,
    NSOpenPanel, NSSavePanel, NSWindow,
};
use objc2_foundation::NSString;
use std::{path::PathBuf, sync::mpsc};
use tauri::{Manager, WebviewWindow};

type Answer<T> = mpsc::Sender<T>;

fn sheet<T: Send + 'static>(
    window: &WebviewWindow,
    begin: impl FnOnce(MainThreadMarker, &NSWindow, Answer<T>) + Send + 'static,
) -> Option<T> {
    let (answer, answered) = mpsc::channel();
    let asking = window.clone();
    window
        .app_handle()
        .run_on_main_thread(move || {
            let Some(main) = MainThreadMarker::new() else {
                return;
            };
            let Ok(pointer) = asking.ns_window() else {
                return;
            };
            if let Some(owner) = unsafe { Retained::retain(pointer.cast::<NSWindow>()) } {
                begin(main, &owner, answer);
            }
        })
        .ok()?;
    answered.recv().ok()
}

fn cyrillic(text: &str) -> bool {
    text.chars().any(|c| ('а'..='я').contains(&c))
}

pub(crate) fn ask(window: &WebviewWindow, text: &str, warning: bool) -> bool {
    let (title, details) = text.split_once("\n\n").unwrap_or((text, ""));
    let (title, details) = (title.to_owned(), details.to_owned());
    sheet(window, move |main, owner, answer| {
        let alert = NSAlert::new(main);
        alert.setMessageText(&NSString::from_str(&title));
        alert.setInformativeText(&NSString::from_str(&details));
        alert.setAlertStyle(if warning {
            NSAlertStyle::Critical
        } else {
            NSAlertStyle::Informational
        });
        let (agree, cancel) = if cyrillic(&title) {
            ("Продолжить", "Отмена")
        } else {
            ("Continue", "Cancel")
        };
        alert
            .addButtonWithTitle(&NSString::from_str(agree))
            .setKeyEquivalent(&NSString::from_str(""));
        alert
            .addButtonWithTitle(&NSString::from_str(cancel))
            .setKeyEquivalent(&NSString::from_str("\r"));
        let done = RcBlock::new(move |response: NSModalResponse| {
            let _ = answer.send(response == NSAlertFirstButtonReturn);
        });
        alert.beginSheetModalForWindow_completionHandler(owner, Some(&done));
    })
    .unwrap_or(false)
}

#[cfg(product)]
pub(crate) async fn consent(
    window: &WebviewWindow,
    text: &str,
    warning: bool,
) -> crate::code_workspace::Reply<bool> {
    crate::menu_window::trusted_owner(window)?;
    let (window, text) = (window.clone(), text.to_owned());
    crate::code_workspace::blocking(move || Ok(ask(&window, &text, warning))).await
}

#[cfg(product)]
pub(crate) fn warn(window: &tauri::Window, text: &str) -> bool {
    window
        .app_handle()
        .get_webview_window(window.label())
        .is_some_and(|window| ask(&window, text, true))
}

fn chosen(response: NSModalResponse, panel: &NSSavePanel) -> Option<PathBuf> {
    if response != NSModalResponseOK {
        return None;
    }
    let path = PathBuf::from(panel.URL()?.path()?.to_string());
    let folder = path.parent()?.canonicalize().ok()?;
    Some(folder.join(path.file_name()?))
}

pub(crate) fn choose(window: &WebviewWindow, folder: bool) -> Option<PathBuf> {
    sheet(window, move |main, owner, answer| {
        let panel = NSOpenPanel::openPanel(main);
        panel.setCanChooseDirectories(folder);
        panel.setCanChooseFiles(!folder);
        panel.setAllowsMultipleSelection(false);
        panel.setResolvesAliases(true);
        let shown = panel.clone();
        let done = RcBlock::new(move |response: NSModalResponse| {
            let _ = answer.send(chosen(response, &shown));
        });
        panel.beginSheetModalForWindow_completionHandler(owner, &done);
    })
    .flatten()
}

#[cfg(product)]
pub(crate) fn choose_target(window: &WebviewWindow, name: &str) -> Option<PathBuf> {
    let name = name.to_owned();
    sheet(window, move |main, owner, answer| {
        let panel = NSSavePanel::savePanel(main);
        panel.setCanCreateDirectories(true);
        panel.setNameFieldStringValue(&NSString::from_str(&name));
        let shown = panel.clone();
        let done = RcBlock::new(move |response: NSModalResponse| {
            let _ = answer.send(chosen(response, &shown));
        });
        panel.beginSheetModalForWindow_completionHandler(owner, &done);
    })
    .flatten()
}
