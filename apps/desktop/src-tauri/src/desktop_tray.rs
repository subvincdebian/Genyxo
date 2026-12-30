#[cfg(windows)]
use crate::os::icon;
use crate::{
    code_terminal,
    desktop_prefs::{FAILED, Reply, current, learn, show_main},
    os::{startup, taskbar},
    packaged_workspace_window, quick_window,
};
use serde::Deserialize;
use std::{
    sync::{
        Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};
#[cfg(any(target_os = "macos", test))]
use tauri::image::Image;
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalRect, PhysicalSize, State,
    WebviewWindow, Wry,
    menu::{IsMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

pub(crate) const TRAY: &str = "genyxo";
const EVENT: &str = "desktop:tray";
const SILENCE: Duration = Duration::from_millis(1_500);
const USUAL_SIZE: (f64, f64) = (1_240.0, 800.0);
const USUAL: [&str; 11] = [
    "Open Genyxo",
    "New chat",
    "Settings",
    "Quit Genyxo",
    "Quick question",
    "Reset window position",
    "Restart Genyxo",
    "New Code task",
    "Updated just now",
    "Updated {0} min ago",
    "Updated {0} h ago",
];
pub(crate) const MAX_WORDS: usize = USUAL.len();

pub(crate) fn plain(text: &str) -> bool {
    !text.is_empty() && text.len() <= 120 && !text.chars().any(char::is_control)
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Face {
    here: bool,
    words: Vec<String>,
    facts: Vec<String>,
    updated: Option<u64>,
    tip: String,
    unread: bool,
}
impl Face {
    fn valid(&self) -> bool {
        self.words.len() <= MAX_WORDS
            && self.facts.len() <= 3
            && self.words.iter().chain(&self.facts).all(|text| plain(text))
            && (self.tip.is_empty() || plain(&self.tip))
    }
}

struct Items {
    named: Vec<(usize, MenuItem<Wry>)>,
    facts: Vec<MenuItem<Wry>>,
    age: Option<MenuItem<Wry>>,
    key: Option<String>,
}

#[derive(Default)]
pub(crate) struct Tray {
    face: Mutex<Face>,
    items: Mutex<Option<Items>>,
    heard: AtomicBool,
    waiting: Mutex<Option<&'static str>>,
    leaving: AtomicBool,
}

fn word(words: &[String], index: usize) -> String {
    words
        .get(index)
        .map_or(USUAL[index], String::as_str)
        .to_owned()
}

fn age(words: &[String], updated: u64, now: u64) -> String {
    let minutes = now.saturating_sub(updated) / 60_000;
    let (index, count) = match minutes {
        0 => (8, 0),
        1..60 => (9, minutes),
        _ => (10, minutes / 60),
    };
    word(words, index).replace("{0}", &count.to_string())
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_millis() as u64)
}

fn act(app: &AppHandle, id: &str) {
    match id {
        "open" => show_main(app),
        "quick" => quick_window::open(app),
        "reset" => reset(app),
        "new" => tell(app, "new"),
        "settings" => tell(app, "settings"),
        "task" => tell(app, "task"),
        "quit" => leave(app, false),
        "restart" => leave(app, true),
        _ => {}
    }
}

pub(crate) fn asked(app: &AppHandle, id: &'static str) {
    act(app, id);
}

fn tell(app: &AppHandle, id: &'static str) {
    show_main(app);
    let Some(tray) = app.try_state::<Tray>() else {
        return;
    };
    if tray.heard.load(Ordering::Acquire) {
        let _ = app.emit_to("main", EVENT, id);
    } else if let Ok(mut waiting) = tray.waiting.lock() {
        *waiting = Some(id);
    }
}

fn leave(app: &AppHandle, again: bool) {
    let Some(tray) = app
        .try_state::<Tray>()
        .filter(|tray| tray.heard.load(Ordering::Acquire))
    else {
        return finish(app, again);
    };
    tray.leaving.store(true, Ordering::Release);
    let _ = app.emit_to("main", EVENT, if again { "restart" } else { "quit" });
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(SILENCE);
        if app.state::<Tray>().leaving.swap(false, Ordering::AcqRel) {
            finish(&app, again);
        }
    });
}

fn finish(app: &AppHandle, again: bool) {
    if again {
        let _ = startup::restart(app);
    } else {
        code_terminal::quit(app);
    }
}

fn middle(room: PhysicalRect<i32, u32>, size: PhysicalSize<u32>) -> PhysicalPosition<i32> {
    PhysicalPosition::new(
        room.position.x + (room.size.width.saturating_sub(size.width) / 2) as i32,
        room.position.y + (room.size.height.saturating_sub(size.height) / 2) as i32,
    )
}

fn usual_size(room: PhysicalSize<u32>, scale: f64) -> PhysicalSize<u32> {
    let side = |wanted: f64, room: u32| ((wanted * scale) as u32).min(room - room / 10);
    PhysicalSize::new(
        side(USUAL_SIZE.0, room.width),
        side(USUAL_SIZE.1, room.height),
    )
}

fn reset(app: &AppHandle) {
    show_main(app);
    let Some(main) = app.get_webview_window("main") else {
        return;
    };
    let _ = main.set_fullscreen(false);
    let _ = main.unmaximize();
    let Ok(Some(monitor)) = main.primary_monitor() else {
        let _ = main.center();
        return;
    };
    let room = *monitor.work_area();
    let _ = main.set_position(room.position);
    let _ = main.set_size(usual_size(room.size, monitor.scale_factor()));
    if let Ok(size) = main.outer_size() {
        let _ = main.set_position(middle(room, size));
    }
}

fn build(app: &AppHandle, facts: usize, key: Option<&str>) -> tauri::Result<(Menu<Wry>, Items)> {
    let item = |id: &str, on: bool, key: Option<&str>| {
        MenuItem::with_id(app, id, "…", on, key)
            .or_else(|_| MenuItem::with_id(app, id, "…", on, None::<&str>))
    };
    let named = [
        (0, "open"),
        (1, "new"),
        (4, "quick"),
        (5, "reset"),
        (2, "settings"),
        (6, "restart"),
        (3, "quit"),
    ]
    .into_iter()
    .map(|(index, id)| Ok((index, item(id, true, key.filter(|_| id == "quick"))?)))
    .collect::<tauri::Result<Vec<_>>>()?;
    let shown = (0..facts)
        .map(|index| item(&format!("fact-{index}"), false, None))
        .collect::<tauri::Result<Vec<_>>>()?;
    let age = (facts > 0)
        .then(|| item("fact-age", false, None))
        .transpose()?;
    let lines = (0..3)
        .map(|_| PredefinedMenuItem::separator(app))
        .collect::<tauri::Result<Vec<_>>>()?;
    let mut list: Vec<&dyn IsMenuItem<Wry>> = Vec::new();
    for (_, item) in &named[..4] {
        list.push(item);
    }
    list.push(&lines[0]);
    if let Some(age) = &age {
        for item in &shown {
            list.push(item);
        }
        list.push(age);
        list.push(&lines[1]);
    }
    list.push(&named[4].1);
    list.push(&lines[2]);
    list.push(&named[5].1);
    list.push(&named[6].1);
    let menu = Menu::with_items(app, &list)?;
    Ok((
        menu,
        Items {
            named,
            facts: shown,
            age,
            key: key.map(str::to_owned),
        },
    ))
}

fn write(items: &Items, words: &[String], face: &Face) {
    for (index, item) in &items.named {
        let _ = item.set_text(word(words, *index));
    }
    for (item, text) in items.facts.iter().zip(&face.facts) {
        let _ = item.set_text(text);
    }
    if let Some(item) = &items.age {
        let _ = item.set_text(age(words, face.updated.unwrap_or_else(now), now()));
    }
}

fn draw(app: &AppHandle) -> tauri::Result<()> {
    let prefs = current(app);
    let tray = app.state::<Tray>();
    let (Ok(mut items), Ok(face)) = (tray.items.lock(), tray.face.lock().map(|face| face.clone()))
    else {
        return Ok(());
    };
    if !prefs.tray {
        app.remove_tray_by_id(TRAY);
        *items = None;
        return Ok(());
    }
    let key = (prefs.quick && !quick_window::refused(app).contains(&"quick"))
        .then_some(prefs.quick_key.as_str());
    let shown = app.tray_by_id(TRAY);
    let fits = items
        .as_ref()
        .is_some_and(|items| items.facts.len() == face.facts.len() && items.key.as_deref() == key);
    if !fits || shown.is_none() {
        let (menu, fresh) = build(app, face.facts.len(), key)?;
        match &shown {
            Some(icon) => icon.set_menu(Some(menu))?,
            None => place(app, &menu)?,
        }
        *items = Some(fresh);
    }
    if let Some(items) = items.as_ref() {
        write(items, &prefs.words, &face);
    }
    if let Some(icon) = app.tray_by_id(TRAY) {
        let tip = if face.tip.is_empty() {
            "Genyxo"
        } else {
            &face.tip
        };
        let _ = icon.set_tooltip(Some(tip));
    }
    Ok(())
}

fn place(app: &AppHandle, menu: &Menu<Wry>) -> tauri::Result<()> {
    let mut builder = TrayIconBuilder::with_id(TRAY)
        .menu(menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| act(app, event.id().as_ref()))
        .on_tray_icon_event(|icon, event| match event {
            TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } => show_main(icon.app_handle()),
            TrayIconEvent::Enter { .. } => {
                let app = icon.app_handle();
                let _ = draw(app);
                let _ = app.emit_to("main", EVENT, "look");
            }
            _ => {}
        });
    #[cfg(windows)]
    {
        builder = builder.icon(icon::tray());
    }
    #[cfg(target_os = "macos")]
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon_templated(framed(icon));
    }
    builder.build(app).map(|_| ())
}

#[cfg(any(target_os = "macos", test))]
fn framed(icon: &Image<'_>) -> Image<'static> {
    let (width, height) = (icon.width() as usize, icon.height() as usize);
    let edge = width.max(height) / 6;
    let row = (width + 2 * edge) * 4;
    let mut rgba = vec![0; row * (height + 2 * edge)];
    for (line, pixels) in icon.rgba().chunks_exact(width * 4).enumerate() {
        let start = (line + edge) * row + edge * 4;
        rgba[start..start + pixels.len()].copy_from_slice(pixels);
    }
    Image::new_owned(rgba, (width + 2 * edge) as u32, (height + 2 * edge) as u32)
}

pub(crate) fn mark(app: &AppHandle) {
    let unread = app
        .try_state::<Tray>()
        .is_some_and(|tray| tray.face.lock().is_ok_and(|face| face.unread));
    if let Some(main) = app.get_webview_window("main") {
        taskbar::mark(&main, unread);
    }
}

pub(crate) fn refresh(app: &AppHandle) -> Reply<()> {
    let handle = app.clone();
    app.run_on_main_thread(move || {
        let _ = draw(&handle);
        mark(&handle);
        let words = current(&handle).words;
        taskbar::tasks(startup::ASKS.map(|(flag, _, id)| {
            let index = match id {
                "new" => 1,
                "task" => 7,
                _ => 4,
            };
            (flag, word(&words, index))
        }));
    })
    .map_err(|_| FAILED)
}

#[tauri::command]
pub(crate) async fn desktop_face(
    app: AppHandle,
    window: WebviewWindow,
    tray: State<'_, Tray>,
    face: Face,
) -> Reply<()> {
    if window.label() != "main" || !packaged_workspace_window(&window) {
        return Err("denied");
    }
    if !face.valid() {
        return Err("invalid");
    }
    if !face.words.is_empty() {
        learn(&app, &face.words)?;
    }
    let here = face.here;
    *tray.face.lock().map_err(|_| FAILED)? = face;
    tray.heard.store(here, Ordering::Release);
    let waiting = tray
        .waiting
        .lock()
        .ok()
        .and_then(|mut waiting| waiting.take_if(|_| here));
    if let Some(id) = waiting {
        let _ = app.emit_to("main", EVENT, id);
    }
    refresh(&app)
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Step {
    Heard,
    Show,
    Quit,
    Restart,
}

#[tauri::command]
pub(crate) async fn desktop_leave(
    app: AppHandle,
    window: WebviewWindow,
    tray: State<'_, Tray>,
    step: Step,
) -> Reply<()> {
    if window.label() != "main" || !packaged_workspace_window(&window) {
        return Err("denied");
    }
    tray.leaving.store(false, Ordering::Release);
    match step {
        Step::Heard => {}
        Step::Show => show_main(&app),
        Step::Quit => app.exit(0),
        Step::Restart => startup::restart(&app)?,
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_menu_bar_icon_gets_an_even_margin() {
        let icon = framed(&Image::new_owned(vec![255; 6 * 6 * 4], 6, 6));
        assert_eq!((icon.width(), icon.height()), (8, 8));
        let solid = icon
            .rgba()
            .as_chunks::<4>()
            .0
            .iter()
            .filter(|dot| dot[3] == 255);
        assert_eq!(solid.count(), 36);
        assert_eq!(&icon.rgba()[..9 * 4], [0; 36]);
        assert_eq!(icon.rgba()[9 * 4 + 3], 255);
    }

    #[test]
    fn the_age_of_the_facts_is_told_in_the_language_of_the_app() {
        let minute = 60_000;
        assert_eq!(age(&[], 0, minute - 1), "Updated just now");
        assert_eq!(age(&[], 0, 8 * minute), "Updated 8 min ago");
        assert_eq!(age(&[], 0, 59 * minute), "Updated 59 min ago");
        assert_eq!(age(&[], 0, 150 * minute), "Updated 2 h ago");
        assert_eq!(age(&[], 5, 0), "Updated just now");
        let mut words = USUAL.map(str::to_owned).to_vec();
        words[9] = "Обновлено {0} мин назад".into();
        assert_eq!(age(&words, 0, 8 * minute), "Обновлено 8 мин назад");
    }

    #[test]
    fn a_reset_window_fits_the_middle_of_any_screen() {
        for (width, height, scale) in [(1_920, 1_040, 1.0), (3_840, 2_100, 2.0), (1_024, 600, 1.5)]
        {
            let room = PhysicalRect {
                position: PhysicalPosition::new(-width, 40),
                size: PhysicalSize::new(width as u32, height as u32),
            };
            let size = usual_size(room.size, scale);
            let at = middle(room, size);
            assert!(size.width < room.size.width && size.height < room.size.height);
            assert!(at.x > -width && at.y > 40);
            let right = -(at.x + size.width as i32);
            assert!((right - (at.x + width)).abs() <= 1);
        }
        assert_eq!(
            usual_size(PhysicalSize::new(1_920, 1_040), 1.0),
            PhysicalSize::new(1_240, 800)
        );
    }

    #[test]
    fn the_menu_accepts_only_short_plain_text() {
        let face = |facts: &[&str]| Face {
            facts: facts.iter().map(|&text| text.into()).collect(),
            ..Face::default()
        };
        assert!(face(&["12 credits", "Today: 3"]).valid());
        assert!(!face(&["a", "b", "c", "d"]).valid());
        assert!(!face(&["a\tb"]).valid());
        assert!(!face(&[""]).valid());
        assert!(!face(&[&"x".repeat(121)]).valid());
    }
}
