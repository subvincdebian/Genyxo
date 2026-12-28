use crate::packaged_workspace_window;
use serde::Deserialize;
use tauri::WebviewWindow;

const INVALID: &str = "invalid";
const WORDS: usize = 7;

#[derive(Deserialize)]
pub(crate) struct Row {
    pub(crate) id: String,
    pub(crate) title: String,
    pub(crate) keys: String,
}

#[derive(Deserialize)]
pub(crate) struct Group {
    pub(crate) id: String,
    pub(crate) title: String,
    pub(crate) rows: Vec<Option<Row>>,
}

#[derive(Deserialize)]
pub(crate) struct Bar {
    pub(crate) app: Vec<Row>,
    pub(crate) words: Vec<String>,
    pub(crate) groups: Vec<Group>,
}

fn label(text: &str) -> bool {
    !text.is_empty() && text.len() <= 160 && !text.chars().any(char::is_control)
}

fn name(text: &str) -> bool {
    (1..=40).contains(&text.len())
        && text
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte == b'-')
}

impl Row {
    fn valid(&self) -> bool {
        name(&self.id)
            && label(&self.title)
            && self.keys.len() <= 60
            && self
                .keys
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'+')
    }
}

impl Bar {
    fn valid(&self) -> bool {
        self.app.len() <= 8
            && self.app.iter().all(Row::valid)
            && self.words.len() == WORDS
            && self.words.iter().all(|word| label(word))
            && self.groups.len() <= 10
            && self.groups.iter().all(|group| {
                name(&group.id)
                    && label(&group.title)
                    && group.rows.len() <= 48
                    && group.rows.iter().flatten().all(Row::valid)
            })
    }
}

#[tauri::command]
pub(crate) async fn desktop_menu_bar(window: WebviewWindow, bar: Bar) -> Result<(), &'static str> {
    if !packaged_workspace_window(&window) || !bar.valid() {
        return Err(INVALID);
    }
    #[cfg(target_os = "macos")]
    return crate::os::frame::fill(&window, &bar).map_err(|_| INVALID);
    #[cfg(not(target_os = "macos"))]
    Err(INVALID)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bar(id: &str, title: &str, keys: &str) -> Bar {
        serde_json::from_value(serde_json::json!({
            "app": [{"id": id, "title": title, "keys": keys}],
            "words": ["a", "b", "c", "d", "e", "f", "g"],
            "groups": [{"id": "file", "title": "File", "rows": [
                {"id": "new-chat", "title": "New Chat", "keys": "Cmd+KeyN"}, null
            ]}]
        }))
        .unwrap()
    }

    #[test]
    fn only_short_plain_menu_rows_are_accepted() {
        assert!(bar("about", "О Genyxo", "").valid());
        assert!(!bar("about", "a\nb", "").valid());
        assert!(!bar("bar:quit", "Quit", "").valid());
        assert!(!bar("about", "About", "Cmd+;").valid());
        assert!(!bar("about", "", "").valid());
    }
}
