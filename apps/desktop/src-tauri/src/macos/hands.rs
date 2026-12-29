use super::{
    keys::{front, may_type, secret_field},
    pointer::{cover_near, cursor},
};
use crate::pet_hands::{
    Button, Combo, Frame, Item, NEAR_NAMES, REFUSED, Reply, View, alive, closed_app, closest,
    may_open, person_moved, person_pressed, within,
};
use crate::pet_record::{Field, MAX_VALUE, Mark};
use objc2_app_kit::{
    NSApplicationActivationOptions, NSApplicationActivationPolicy, NSRunningApplication,
    NSWorkspace,
};
use objc2_core_foundation::{CFArray, CFBoolean, CFRetained, CFString, CFType, CGPoint, CGSize};
use objc2_core_graphics::{
    CGEvent, CGEventField, CGEventFlags, CGEventSource, CGEventSourceStateID, CGEventTapLocation,
    CGEventType, CGMouseButton, CGPreflightScreenCaptureAccess, CGRequestScreenCaptureAccess,
    CGScrollEventUnit, CGSessionCopyCurrentDictionary,
};
use std::{
    collections::VecDeque,
    ffi::c_void,
    path::PathBuf,
    process::Command,
    ptr::NonNull,
    sync::{
        Mutex,
        atomic::{AtomicBool, AtomicU32, Ordering},
    },
    time::{Duration, Instant},
};
use tauri::{Manager, Monitor, WebviewWindow};

const MAX_ITEMS: usize = 140;
const MAX_WALK: usize = 2_500;
const PATIENCE: Duration = Duration::from_millis(2_500);
const GLIDE: Duration = Duration::from_millis(140);
const NEAR: f64 = 24.0;
const ESCAPE: u16 = 53;
type Point = (f64, f64);

#[link(name = "ApplicationServices", kind = "framework")]
unsafe extern "C" {
    fn AXUIElementCreateSystemWide() -> *mut CFType;
    fn AXUIElementCreateApplication(pid: i32) -> *mut CFType;
    fn AXUIElementCopyAttributeValue(
        element: &CFType,
        name: &CFString,
        value: *mut *mut CFType,
    ) -> i32;
    fn AXUIElementSetAttributeValue(element: &CFType, name: &CFString, value: &CFType) -> i32;
    fn AXUIElementCopyElementAtPosition(
        element: &CFType,
        x: f32,
        y: f32,
        found: *mut *mut CFType,
    ) -> i32;
    fn AXUIElementGetPid(element: &CFType, pid: *mut i32) -> i32;
    fn AXUIElementSetMessagingTimeout(element: &CFType, seconds: f32) -> i32;
    fn AXValueGetValue(value: &CFType, kind: u32, target: *mut c_void) -> u8;
}

#[derive(Clone, Debug, Default)]
pub(crate) struct Place {
    pub(crate) program: String,
    pub(crate) title: String,
    pub(crate) own: bool,
    pub(crate) elevated: bool,
}

#[derive(Clone, Debug, Default)]
pub(crate) struct Focus {
    pub(crate) name: String,
    pub(crate) editable: bool,
    pub(crate) secret: bool,
}

type Node = CFRetained<CFType>;

fn owned(raw: *mut CFType) -> Option<Node> {
    NonNull::new(raw).map(|raw| unsafe { CFRetained::from_raw(raw) })
}

pub(super) fn read(node: &CFType, name: &'static str) -> Option<Node> {
    let mut value = std::ptr::null_mut();
    let status = unsafe {
        AXUIElementCopyAttributeValue(node, &CFString::from_static_str(name), &mut value)
    };
    let value = owned(value);
    (status == 0).then_some(value).flatten()
}

pub(super) fn text(node: &CFType, name: &'static str) -> String {
    read(node, name)
        .and_then(|value| value.downcast_ref::<CFString>().map(ToString::to_string))
        .unwrap_or_default()
}

fn list(node: &CFType, name: &'static str) -> Vec<Node> {
    let Some(value) = read(node, name) else {
        return Vec::new();
    };
    let Some(array) = value.downcast_ref::<CFArray>() else {
        return Vec::new();
    };
    (0..array.count())
        .filter_map(|index| {
            let raw = unsafe { array.value_at_index(index) }.cast::<CFType>();
            NonNull::new(raw.cast_mut()).map(|raw| unsafe { CFRetained::retain(raw) })
        })
        .collect()
}

fn area(node: &CFType) -> Option<[f64; 4]> {
    let (at, size) = (read(node, "AXPosition")?, read(node, "AXSize")?);
    let mut point = CGPoint::new(0.0, 0.0);
    let mut extent = CGSize::new(0.0, 0.0);
    let found = unsafe {
        AXValueGetValue(&at, 1, (&raw mut point).cast()) != 0
            && AXValueGetValue(&size, 2, (&raw mut extent).cast()) != 0
    };
    found.then_some([point.x, point.y, extent.width, extent.height])
}

fn clean(name: &str, limit: usize) -> String {
    name.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .filter(|c| !c.is_control())
        .take(limit)
        .collect()
}

fn name(node: &CFType) -> String {
    ["AXTitle", "AXDescription", "AXPlaceholderValue", "AXHelp"]
        .into_iter()
        .map(|part| clean(&text(node, part), 100))
        .find(|name| !name.is_empty())
        .unwrap_or_default()
}

pub(super) fn application(pid: i32) -> Option<Node> {
    let app = owned(unsafe { AXUIElementCreateApplication(pid) })?;
    unsafe { AXUIElementSetMessagingTimeout(&app, 1.0) };
    Some(app)
}

fn front_pid() -> i32 {
    i32::try_from(front()).unwrap_or(0)
}

fn mine(pid: i32) -> bool {
    pid.cast_unsigned() == std::process::id()
}

fn place(pid: i32) -> Place {
    let program = NSRunningApplication::runningApplicationWithProcessIdentifier(pid)
        .and_then(|app| app.localizedName())
        .map(|name| name.to_string())
        .unwrap_or_default();
    Place {
        title: application(pid)
            .and_then(|app| read(&app, "AXFocusedWindow"))
            .map(|window| clean(&text(&window, "AXTitle"), 200))
            .unwrap_or_default(),
        own: mine(pid),
        elevated: program.is_empty(),
        program,
    }
}

pub(crate) fn ready(ask: bool) -> bool {
    let typing = may_type();
    let seeing = CGPreflightScreenCaptureAccess() || (ask && CGRequestScreenCaptureAccess());
    typing && seeing
}

pub(crate) fn shell_program(program: &str) -> bool {
    matches!(program, "Spotlight" | "Finder")
}

pub(crate) fn calm() -> Option<u32> {
    let session = CGSessionCopyCurrentDictionary()?;
    let locked = CFString::from_static_str("CGSSessionScreenIsLocked");
    if unsafe { session.cast_unchecked::<CFString, CFType>() }.contains_key(&locked) {
        return None;
    }
    let seconds = CGEventSource::seconds_since_last_event_type(
        CGEventSourceStateID::HIDSystemState,
        CGEventType(u32::MAX),
    );
    Some(seconds.clamp(0.0, 1e6) as u32)
}

pub(crate) fn front_place() -> Place {
    place(front_pid())
}

fn element_at(at: Point) -> Option<(Node, i32)> {
    let hit = |root: &CFType| {
        let mut found = std::ptr::null_mut();
        let status =
            unsafe { AXUIElementCopyElementAtPosition(root, at.0 as f32, at.1 as f32, &mut found) };
        let found = owned(found).filter(|_| status == 0)?;
        let mut pid = 0;
        (unsafe { AXUIElementGetPid(&found, &mut pid) } == 0).then_some((found, pid))
    };
    let all = owned(unsafe { AXUIElementCreateSystemWide() })?;
    unsafe { AXUIElementSetMessagingTimeout(&all, 1.0) };
    hit(&all)
        .filter(|(_, pid)| !mine(*pid))
        .or_else(|| hit(&*application(front_pid())?))
}

pub(crate) fn place_at(at: Point) -> Place {
    place(element_at(at).map_or_else(front_pid, |(_, pid)| pid))
}

pub(crate) fn names_at(at: Point) -> Vec<String> {
    let mut found = Vec::new();
    let mut next = element_at(at).map(|(node, _)| node);
    for _ in 0..12 {
        let Some(node) = next else { break };
        let name = name(&node);
        if found.len() < NEAR_NAMES || (!name.is_empty() && !found.contains(&name)) {
            found.push(name);
        }
        next = read(&node, "AXParent");
    }
    found
}

fn kind(node: &CFType) -> Option<&'static str> {
    if text(node, "AXSubrole") == "AXSecureTextField" {
        return Some("password");
    }
    Some(match text(node, "AXRole").as_str() {
        "AXButton" | "AXMenuButton" => "button",
        "AXTextField" | "AXTextArea" => "field",
        "AXPopUpButton" | "AXComboBox" => "select",
        "AXCheckBox" => "checkbox",
        "AXRadioButton" => "radio",
        "AXLink" => "link",
        "AXRow" | "AXCell" => "item",
        "AXMenuItem" | "AXMenuBarItem" => "menu",
        "AXTab" => "tab",
        "AXSlider" => "slider",
        _ => return None,
    })
}

pub(crate) fn mark_at(at: Point) -> Option<Mark> {
    let mut named = String::new();
    let mut next = element_at(at).map(|(node, _)| node);
    for _ in 0..6 {
        let Some(node) = next else { break };
        let own = name(&node);
        if named.is_empty() {
            named.clone_from(&own);
        }
        if let Some(kind) = kind(&node) {
            return Some(Mark {
                kind,
                name: if own.is_empty() { named } else { own },
            });
        }
        next = read(&node, "AXParent");
    }
    Some(Mark {
        kind: "",
        name: named,
    })
}

pub(crate) fn field() -> Option<Field> {
    let node = read(&*application(front_pid())?, "AXFocusedUIElement")?;
    let kind = kind(&node).filter(|kind| matches!(*kind, "field" | "select" | "password"))?;
    let secret = kind == "password" || secret_field();
    let value = if secret {
        String::new()
    } else {
        text(&node, "AXValue")
    };
    Some(Field {
        name: name(&node),
        value: clean(&value, MAX_VALUE),
        secret,
        long: value.contains('\n'),
    })
}

pub(crate) fn keys_down() -> Option<String> {
    let state = CGEventSourceStateID::CombinedSessionState;
    let down = |name: &str| code(name).is_some_and(|key| CGEventSource::key_state(state, key));
    let flags = CGEventSource::flags_state(state);
    if !flags.contains(CGEventFlags::MaskCommand) {
        return down("enter").then(|| "Enter".into());
    }
    let shift = if flags.contains(CGEventFlags::MaskShift) {
        "Shift+"
    } else {
        ""
    };
    ('a'..='z')
        .chain('0'..='9')
        .find(|letter| down(&letter.to_string()))
        .map(|letter| format!("Cmd+{shift}{}", letter.to_ascii_uppercase()))
}

pub(crate) fn focus() -> Focus {
    let found = application(front_pid()).and_then(|app| read(&app, "AXFocusedUIElement"));
    let Some(node) = found else {
        return Focus {
            secret: secret_field(),
            ..Default::default()
        };
    };
    let kind = kind(&node);
    Focus {
        name: name(&node),
        editable: matches!(kind, Some("field" | "select" | "password")),
        secret: kind == Some("password") || secret_field(),
    }
}

fn items(app: &CFType, frame: &Frame) -> Vec<Item> {
    let began = Instant::now();
    let mut found = Vec::new();
    let mut queue: VecDeque<Node> = [
        read(app, "AXFocusedWindow").or_else(|| read(app, "AXMainWindow")),
        read(app, "AXMenuBar"),
    ]
    .into_iter()
    .flatten()
    .collect();
    let mut walked = 0;
    while let Some(node) = queue.pop_front() {
        walked += 1;
        if walked > MAX_WALK || found.len() >= MAX_ITEMS || began.elapsed() > PATIENCE {
            break;
        }
        let Some([left, top, width, height]) = area(&node) else {
            continue;
        };
        let middle = (
            left - frame.left + width / 2.0,
            top - frame.top + height / 2.0,
        );
        let inside = (0.0..frame.width).contains(&middle.0)
            && (0.0..frame.height).contains(&middle.1)
            && width >= 4.0
            && height >= 4.0;
        if let Some(kind) = kind(&node)
            && inside
        {
            let name = name(&node);
            if !name.is_empty() || matches!(kind, "field" | "select" | "password") {
                found.push(Item {
                    value: if matches!(kind, "field" | "select") {
                        clean(&text(&node, "AXValue"), 80)
                    } else {
                        String::new()
                    },
                    kind,
                    name,
                    area: [left - frame.left, top - frame.top, width, height],
                });
            }
        }
        if text(&node, "AXRole") != "AXMenuBarItem" || !list(&node, "AXSelectedChildren").is_empty()
        {
            queue.extend(list(&node, "AXChildren"));
        }
    }
    found
}

fn open_now() -> Vec<(i32, String)> {
    NSWorkspace::sharedWorkspace()
        .runningApplications()
        .iter()
        .filter(|app| app.activationPolicy() == NSApplicationActivationPolicy::Regular)
        .filter_map(|app| Some((app.processIdentifier(), app.localizedName()?.to_string())))
        .filter(|(pid, name)| !mine(*pid) && !closed_app(name))
        .collect()
}

fn others() -> Vec<(i32, String)> {
    open_now()
        .into_iter()
        .filter(|(_, name)| within(name))
        .collect()
}

pub(crate) fn running() -> Vec<String> {
    open_now().into_iter().map(|(_, name)| name).collect()
}

pub(crate) fn front_area() -> Option<[f64; 4]> {
    area(&*read(&*application(front_pid())?, "AXFocusedWindow")?)
}

pub(crate) fn secrets_shown() -> bool {
    [
        "1password",
        "bitwarden",
        "keepass",
        "lastpass",
        "dashlane",
        "passwords",
        "keychain",
    ]
    .iter()
    .any(|part| place(front_pid()).program.to_lowercase().contains(part))
}

fn raise(pid: i32) {
    if let Some(app) = NSRunningApplication::runningApplicationWithProcessIdentifier(pid) {
        app.activateWithOptions(NSApplicationActivationOptions::ActivateAllWindows);
    }
    std::thread::sleep(Duration::from_millis(300));
}

fn monitors(window: &WebviewWindow) -> Vec<(Monitor, [f64; 4])> {
    let mut found: Vec<_> = window
        .app_handle()
        .available_monitors()
        .unwrap_or_default()
        .into_iter()
        .map(|monitor| {
            let scale = monitor.scale_factor();
            let at = monitor.position().to_logical::<f64>(scale);
            let size = monitor.size().to_logical::<f64>(scale);
            (monitor, [at.x, at.y, size.width, size.height])
        })
        .collect();
    found.sort_by_key(|(_, [x, y, ..])| (*x != 0.0 || *y != 0.0, *x as i64, *y as i64));
    found
}

pub(crate) fn look(window: &WebviewWindow) -> Reply<View> {
    let windows = others();
    if mine(front_pid())
        && let Some((pid, _)) = windows.iter().find(|(_, name)| name != "Finder")
    {
        raise(*pid);
    }
    let pid = front_pid();
    let app = application(pid).ok_or(REFUSED)?;
    unsafe {
        AXUIElementSetAttributeValue(
            &app,
            &CFString::from_static_str("AXManualAccessibility"),
            CFBoolean::new(true),
        );
    }
    let middle = read(&app, "AXFocusedWindow")
        .and_then(|front| area(&front))
        .map(|[x, y, width, height]| (x + width / 2.0, y + height / 2.0));
    let screens = monitors(window);
    let screen = middle
        .and_then(|(x, y)| {
            screens.iter().position(|(_, [left, top, width, height])| {
                x >= *left && y >= *top && x < left + width && y < top + height
            })
        })
        .unwrap_or(0);
    let (monitor, [left, top, width, height]) = screens.get(screen).ok_or(REFUSED)?;
    cover_near(window, monitor);
    let frame = Frame {
        screen,
        left: *left,
        top: *top,
        width: *width,
        height: *height,
        scale: 1.0,
    };
    let place = place(pid);
    if place.own {
        return Ok(View {
            frame,
            place: Place {
                program: "desktop".into(),
                ..Default::default()
            },
            items: Vec::new(),
            windows: Vec::new(),
        });
    }
    Ok(View {
        frame,
        items: items(&app, &frame),
        place,
        windows: windows
            .into_iter()
            .map(|(_, title)| title)
            .take(20)
            .collect(),
    })
}

static RECENT: Mutex<VecDeque<Point>> = Mutex::new(VecDeque::new());
static BUSY: AtomicBool = AtomicBool::new(false);
static ROUND: AtomicU32 = AtomicU32::new(0);

struct Working;
impl Working {
    fn start() -> Self {
        BUSY.store(true, Ordering::Release);
        Self
    }
}
impl Drop for Working {
    fn drop(&mut self) {
        std::thread::sleep(Duration::from_millis(60));
        BUSY.store(false, Ordering::Release);
    }
}

fn expect(at: Point) {
    if let Ok(mut recent) = RECENT.lock() {
        if recent.len() == 16 {
            recent.pop_front();
        }
        recent.push_back(at);
    }
}

fn pointer(kind: CGEventType, at: Point, button: CGMouseButton, count: i64) -> Reply<()> {
    expect(at);
    let event =
        CGEvent::new_mouse_event(None, kind, CGPoint::new(at.0, at.1), button).ok_or("blocked")?;
    CGEvent::set_integer_value_field(Some(&event), CGEventField::MouseEventClickState, count);
    CGEvent::post(CGEventTapLocation::HIDEventTap, Some(&event));
    Ok(())
}

fn glide(to: Point, time: Duration, kind: CGEventType) -> Reply<()> {
    let from = cursor().ok_or(REFUSED)?;
    let began = Instant::now();
    loop {
        if !alive() {
            return Err("stopped");
        }
        let part = (began.elapsed().as_secs_f64() / time.as_secs_f64()).min(1.0);
        let eased = 1.0 - (1.0 - part).powi(3);
        pointer(
            kind,
            (
                from.0 + (to.0 - from.0) * eased,
                from.1 + (to.1 - from.1) * eased,
            ),
            CGMouseButton::Left,
            0,
        )?;
        if part >= 1.0 {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(8));
    }
}

pub(crate) fn click(at: Point, button: Button, count: u32) -> Reply<()> {
    let _working = Working::start();
    glide(at, GLIDE, CGEventType::MouseMoved)?;
    let (down, up, which) = match button {
        Button::Left => (
            CGEventType::LeftMouseDown,
            CGEventType::LeftMouseUp,
            CGMouseButton::Left,
        ),
        Button::Right => (
            CGEventType::RightMouseDown,
            CGEventType::RightMouseUp,
            CGMouseButton::Right,
        ),
    };
    for turn in 1..=i64::from(count) {
        pointer(down, at, which, turn)?;
        std::thread::sleep(Duration::from_millis(40));
        pointer(up, at, which, turn)?;
        std::thread::sleep(Duration::from_millis(40));
    }
    Ok(())
}

pub(crate) fn drag(from: Point, to: Point) -> Reply<()> {
    let _working = Working::start();
    glide(from, GLIDE, CGEventType::MouseMoved)?;
    pointer(CGEventType::LeftMouseDown, from, CGMouseButton::Left, 1)?;
    std::thread::sleep(Duration::from_millis(120));
    let moved = glide(
        to,
        Duration::from_millis(500),
        CGEventType::LeftMouseDragged,
    );
    let end = if moved.is_ok() {
        to
    } else {
        cursor().unwrap_or(to)
    };
    pointer(CGEventType::LeftMouseUp, end, CGMouseButton::Left, 1)?;
    moved
}

pub(crate) fn scroll(at: Point, lines: i32) -> Reply<()> {
    let _working = Working::start();
    glide(at, GLIDE, CGEventType::MouseMoved)?;
    for _ in 0..lines.abs() {
        if !alive() {
            return Err("stopped");
        }
        let event = CGEvent::new_scroll_wheel_event2(
            None,
            CGScrollEventUnit::Line,
            1,
            -lines.signum(),
            0,
            0,
        )
        .ok_or("blocked")?;
        CGEvent::post(CGEventTapLocation::HIDEventTap, Some(&event));
        std::thread::sleep(Duration::from_millis(12));
    }
    Ok(())
}

fn stroke(code: u16, flags: CGEventFlags) -> Reply<()> {
    for down in [true, false] {
        let event = CGEvent::new_keyboard_event(None, code, down).ok_or("blocked")?;
        CGEvent::set_flags(Some(&event), flags);
        CGEvent::post(CGEventTapLocation::HIDEventTap, Some(&event));
        std::thread::sleep(Duration::from_millis(12));
    }
    Ok(())
}

pub(crate) fn write(text: &str) -> Reply<()> {
    let _working = Working::start();
    let target = front();
    let symbols: Vec<char> = text.replace("\r\n", "\n").chars().collect();
    let pause = Duration::from_millis((2_400 / symbols.len().max(1) as u64).clamp(4, 28));
    for symbol in symbols {
        if !alive() {
            return Err("stopped");
        }
        if front() != target {
            return Err("moved");
        }
        match symbol {
            '\n' => stroke(36, CGEventFlags::empty())?,
            '\t' => stroke(48, CGEventFlags::empty())?,
            _ => match super::keys::type_text(symbol.encode_utf8(&mut [0; 4]), alive) {
                "typed" => {}
                other => return Err(other),
            },
        }
        std::thread::sleep(pause);
    }
    Ok(())
}

fn code(name: &str) -> Option<u16> {
    const KEYS: [(&str, u16); 62] = [
        ("a", 0),
        ("s", 1),
        ("d", 2),
        ("f", 3),
        ("h", 4),
        ("g", 5),
        ("z", 6),
        ("x", 7),
        ("c", 8),
        ("v", 9),
        ("b", 11),
        ("q", 12),
        ("w", 13),
        ("e", 14),
        ("r", 15),
        ("y", 16),
        ("t", 17),
        ("1", 18),
        ("2", 19),
        ("3", 20),
        ("4", 21),
        ("6", 22),
        ("5", 23),
        ("9", 25),
        ("7", 26),
        ("8", 28),
        ("0", 29),
        ("o", 31),
        ("u", 32),
        ("i", 34),
        ("p", 35),
        ("l", 37),
        ("j", 38),
        ("k", 40),
        ("n", 45),
        ("m", 46),
        ("enter", 36),
        ("tab", 48),
        ("space", 49),
        ("backspace", 51),
        ("escape", 53),
        ("delete", 117),
        ("left", 123),
        ("right", 124),
        ("down", 125),
        ("up", 126),
        ("home", 115),
        ("end", 119),
        ("pageup", 116),
        ("pagedown", 121),
        ("f1", 122),
        ("f2", 120),
        ("f3", 99),
        ("f4", 118),
        ("f5", 96),
        ("f6", 97),
        ("f7", 98),
        ("f8", 100),
        ("f9", 101),
        ("f10", 109),
        ("f11", 103),
        ("f12", 111),
    ];
    KEYS.iter()
        .find(|(key, _)| *key == name)
        .map(|(_, code)| *code)
}

pub(crate) fn press(keys: &Combo) -> Reply<()> {
    let _working = Working::start();
    let mut flags = CGEventFlags::empty();
    for (on, flag) in [
        (keys.main, CGEventFlags::MaskCommand),
        (keys.control || keys.system, CGEventFlags::MaskControl),
        (keys.alt, CGEventFlags::MaskAlternate),
        (keys.shift, CGEventFlags::MaskShift),
    ] {
        if on {
            flags |= flag;
        }
    }
    stroke(code(&keys.key).ok_or(REFUSED)?, flags)
}

fn programs() -> Vec<(String, PathBuf)> {
    let own = std::env::var_os("HOME").map(|home| PathBuf::from(home).join("Applications"));
    [
        "/Applications",
        "/System/Applications",
        "/System/Applications/Utilities",
    ]
    .into_iter()
    .map(PathBuf::from)
    .chain(own)
    .filter_map(|folder| std::fs::read_dir(folder).ok())
    .flatten()
    .flatten()
    .filter_map(|entry| {
        let path = entry.path();
        let name = path.file_name()?.to_str()?.strip_suffix(".app")?.to_owned();
        (!closed_app(&name)).then_some((name, path))
    })
    .collect()
}

pub(crate) fn open_app(name: &str) -> Reply<Result<String, Vec<String>>> {
    let list: Vec<(String, PathBuf)> = programs()
        .into_iter()
        .filter(|(name, _)| may_open(name, ""))
        .collect();
    let names: Vec<String> = list.iter().map(|(name, _)| name.clone()).collect();
    let Some(found) = closest(name, &names) else {
        let first = name
            .split_whitespace()
            .next()
            .unwrap_or_default()
            .to_lowercase();
        return Ok(Err(names
            .into_iter()
            .filter(|name| !first.is_empty() && name.to_lowercase().contains(&first))
            .take(8)
            .collect()));
    };
    let path = &list
        .iter()
        .find(|(name, _)| name == found)
        .ok_or(REFUSED)?
        .1;
    Command::new("/usr/bin/open")
        .arg(path)
        .status()
        .ok()
        .filter(|status| status.success())
        .ok_or("blocked")?;
    Ok(Ok(found.clone()))
}

pub(crate) fn switch_to(title: &str) -> Reply<Result<Place, Vec<String>>> {
    let list = others();
    let names: Vec<String> = list.iter().map(|(_, name)| name.clone()).collect();
    let Some(found) = closest(title, &names) else {
        return Ok(Err(names.into_iter().take(12).collect()));
    };
    let pid = list
        .iter()
        .find(|(_, name)| name == found)
        .ok_or(REFUSED)?
        .0;
    raise(pid);
    if front_pid() != pid {
        return Err("the program did not come forward");
    }
    Ok(Ok(place(pid)))
}

pub(crate) fn watch() -> Reply<()> {
    let round = ROUND.fetch_add(1, Ordering::AcqRel) + 1;
    if let Ok(mut recent) = RECENT.lock() {
        recent.clear();
    }
    std::thread::Builder::new()
        .name("genyxo-hands".into())
        .spawn(move || {
            let mut last = cursor();
            while ROUND.load(Ordering::Acquire) == round {
                std::thread::sleep(Duration::from_millis(20));
                let state = CGEventSourceStateID::HIDSystemState;
                let working = BUSY.load(Ordering::Acquire);
                if !working && CGEventSource::key_state(state, ESCAPE) {
                    person_pressed(true);
                }
                let now = cursor();
                if let (Some(now), Some(before)) = (now, last) {
                    let gap = |to: &Point| (now.0 - to.0).hypot(now.1 - to.1);
                    let known = RECENT
                        .lock()
                        .is_ok_and(|recent| recent.iter().any(|at| gap(at) < NEAR));
                    if !(working && known) {
                        person_moved(gap(&before) as u64);
                    }
                }
                last = now;
                if !working
                    && [CGMouseButton::Left, CGMouseButton::Right]
                        .into_iter()
                        .any(|button| CGEventSource::button_state(state, button))
                {
                    person_pressed(false);
                }
            }
        })
        .map(|_| ())
        .map_err(|_| REFUSED)
}

pub(crate) fn unwatch() {
    ROUND.fetch_add(1, Ordering::AcqRel);
}

#[cfg(test)]
pub(crate) fn seen_now() -> Option<(Frame, Vec<Item>)> {
    let frame = Frame {
        screen: 0,
        left: 0.0,
        top: 0.0,
        width: 4_000.0,
        height: 3_000.0,
        scale: 1.0,
    };
    Some((frame, items(&*application(front_pid())?, &frame)))
}

#[cfg(test)]
pub(crate) fn nudge() {
    for step in 1..=3 {
        if let Some(event) = CGEvent::new_mouse_event(
            None,
            CGEventType::MouseMoved,
            CGPoint::new(500.0 + f64::from(step) * 60.0, 500.0),
            CGMouseButton::Left,
        ) {
            CGEvent::post(CGEventTapLocation::HIDEventTap, Some(&event));
        }
        std::thread::sleep(Duration::from_millis(40));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_named_key_except_the_windows_key_has_a_code() {
        for name in crate::pet_hands::NAMED {
            assert_eq!(code(name).is_some(), name != "win", "{name}");
        }
        assert_eq!(code("a"), Some(0));
    }

    #[test]
    fn programs_are_found_without_terminals() {
        let found = programs();
        assert!(found.iter().any(|(name, _)| name == "TextEdit"));
        assert!(found.iter().all(|(name, _)| name != "Terminal"));
    }
}
