use crate::desktop_prefs::{FAILED, HIDDEN, Reply};
use std::{
    fs,
    path::{Path, PathBuf},
};
use tauri::AppHandle;

const LABEL: &str = "com.genyxo.desktop";

fn agent() -> Option<PathBuf> {
    std::env::home_dir().map(|home| {
        home.join("Library/LaunchAgents")
            .join(format!("{LABEL}.plist"))
    })
}

fn escaped(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn program() -> Option<String> {
    let path = std::env::current_exe().ok()?;
    Some(format!("<string>{}</string>", escaped(path.to_str()?)))
}

fn plist(program: &str, hidden: bool) -> String {
    let hidden = if hidden {
        format!("<string>{HIDDEN}</string>")
    } else {
        String::new()
    };
    format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>{LABEL}</string>
<key>ProgramArguments</key><array>{program}{hidden}</array>
<key>RunAtLoad</key><true/>
<key>ProcessType</key><string>Interactive</string>
<key>LimitLoadToSessionType</key><string>Aqua</string>
</dict></plist>
"#
    )
}

pub(crate) fn autostart() -> bool {
    agent()
        .and_then(|file| fs::read_to_string(file).ok())
        .zip(program())
        .is_some_and(|(saved, program)| saved.contains(&program))
}

pub(crate) fn settle(_hidden: bool) {}

pub(crate) fn set_autostart(on: bool, hidden: bool) -> Reply<()> {
    let file = agent().ok_or(FAILED)?;
    if !on {
        return if autostart() {
            fs::remove_file(file).map_err(|_| FAILED)
        } else {
            Ok(())
        };
    }
    let text = plist(&program().ok_or(FAILED)?, hidden);
    if fs::read_to_string(&file).is_ok_and(|saved| saved == text) {
        return Ok(());
    }
    fs::create_dir_all(file.parent().ok_or(FAILED)?)
        .and_then(|()| fs::write(file, text))
        .map_err(|_| FAILED)
}

fn library(folder: &Path, part: &str) -> Option<PathBuf> {
    Some(
        folder
            .parent()?
            .parent()?
            .join(part)
            .join(folder.file_name()?),
    )
}

pub(crate) fn web_cache(folder: &Path) -> Vec<PathBuf> {
    library(folder, "Caches").into_iter().collect()
}

pub(crate) fn web_local(folder: &Path) -> Vec<PathBuf> {
    library(folder, "WebKit").into_iter().collect()
}

pub(crate) fn only_one() -> bool {
    true
}

pub(crate) fn wait_for_previous() {}

pub(crate) const ASKS: [(&str, (), &str); 3] = [
    ("--new-chat", (), "new"),
    ("--new-task", (), "task"),
    ("--quick", (), "quick"),
];

pub(crate) fn wanted() -> Option<&'static str> {
    None
}

pub(crate) fn listen_for_second_start(_: &AppHandle) {}

pub(crate) fn restart(app: &AppHandle) -> Reply<()> {
    app.request_restart();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_login_item_names_only_this_program() {
        let text = plist(&format!("<string>{}</string>", escaped("/A & B/x")), true);
        assert!(text.contains("<string>/A &amp; B/x</string><string>--hidden</string>"));
        assert!(!plist("<string>/x</string>", false).contains(HIDDEN));
    }

    #[test]
    fn page_data_is_found_next_to_the_app_folder() {
        let folder = Path::new("/Users/a/Library/Application Support/com.genyxo.desktop");
        assert_eq!(
            web_cache(folder),
            [Path::new("/Users/a/Library/Caches/com.genyxo.desktop")]
        );
    }
}
