use super::{pointer::cover_near, screen};
use crate::pet_hands::{
    Button, Combo, Frame, Item, NEAR_NAMES, REFUSED, Reply, View, alive, closed_app, closest,
    may_open, person_moved, person_pressed, within,
};
use crate::pet_record::{Field, MAX_VALUE, Mark};
use std::{
    sync::{
        Mutex,
        atomic::{AtomicU32, Ordering},
        mpsc::channel,
    },
    time::{Duration, Instant},
};
use tauri::WebviewWindow;
use windows::{
    Win32::{
        Foundation::{CloseHandle, HANDLE, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM},
        Security::{GetTokenInformation, TOKEN_ELEVATION, TOKEN_QUERY, TokenElevation},
        System::{
            Com::{CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx},
            SystemInformation::GetTickCount,
            Threading::{
                GetCurrentThreadId, OpenProcess, OpenProcessToken, PROCESS_NAME_WIN32,
                PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
            },
        },
        UI::{
            Accessibility::{
                CUIAutomation8, IUIAutomation2, IUIAutomationElement, IUIAutomationTextPattern,
                IUIAutomationValuePattern, TreeScope_Descendants, UIA_BoundingRectanglePropertyId,
                UIA_ButtonControlTypeId, UIA_CONTROLTYPE_ID, UIA_CheckBoxControlTypeId,
                UIA_ComboBoxControlTypeId, UIA_ControlTypePropertyId, UIA_DataItemControlTypeId,
                UIA_DocumentControlTypeId, UIA_EditControlTypeId, UIA_HyperlinkControlTypeId,
                UIA_IsOffscreenPropertyId, UIA_IsPasswordPropertyId, UIA_ListItemControlTypeId,
                UIA_MenuItemControlTypeId, UIA_NamePropertyId, UIA_RadioButtonControlTypeId,
                UIA_SliderControlTypeId, UIA_SplitButtonControlTypeId, UIA_TabItemControlTypeId,
                UIA_TextPatternId, UIA_TreeItemControlTypeId, UIA_ValuePatternId,
                UIA_ValueValuePropertyId,
            },
            HiDpi::GetDpiForWindow,
            Input::KeyboardAndMouse::{
                GetAsyncKeyState, GetLastInputInfo, INPUT, INPUT_0, INPUT_KEYBOARD, INPUT_MOUSE,
                KEYBD_EVENT_FLAGS, KEYBDINPUT, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP,
                LASTINPUTINFO, MOUSE_EVENT_FLAGS, MOUSEEVENTF_ABSOLUTE, MOUSEEVENTF_LEFTDOWN,
                MOUSEEVENTF_LEFTUP, MOUSEEVENTF_MOVE, MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP,
                MOUSEEVENTF_VIRTUALDESK, MOUSEEVENTF_WHEEL, MOUSEINPUT, SendInput, VIRTUAL_KEY,
                VK_CONTROL, VK_ESCAPE, VK_LWIN, VK_MENU, VK_RETURN, VK_SHIFT,
            },
            Shell::{
                BHID_EnumItems, FOLDERID_AppsFolder, IEnumShellItems, IShellItem, KF_FLAG_DEFAULT,
                SHGetKnownFolderItem, SIGDN, SIGDN_NORMALDISPLAY, SIGDN_PARENTRELATIVEPARSING,
                ShellExecuteW,
            },
            WindowsAndMessaging::{
                CallNextHookEx, GA_ROOT, GetAncestor, GetCursorPos, GetForegroundWindow,
                GetMessageW, GetSystemMetrics, GetWindowTextW, GetWindowThreadProcessId,
                KBDLLHOOKSTRUCT, MSG, MSLLHOOKSTRUCT, PM_NOREMOVE, PeekMessageW,
                PostThreadMessageW, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN,
                SM_YVIRTUALSCREEN, SW_SHOWNORMAL, SetForegroundWindow, SetWindowsHookExW,
                UnhookWindowsHookEx, WH_KEYBOARD_LL, WH_MOUSE_LL, WM_APP, WM_KEYDOWN, WM_MOUSEMOVE,
                WM_QUIT, WM_SYSKEYDOWN, WindowFromPoint,
            },
        },
    },
    core::{HSTRING, PWSTR, w},
};

const OURS: usize = 0x4745_4e59;
const MAX_ITEMS: usize = 140;
const PATIENCE: u32 = 2_500;
const GLIDE: Duration = Duration::from_millis(140);
type Point = (f64, f64);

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

pub(crate) fn ready(_: bool) -> bool {
    true
}

pub(crate) fn shell_program(program: &str) -> bool {
    [
        "explorer.exe",
        "searchhost.exe",
        "startmenuexperiencehost.exe",
        "searchapp.exe",
    ]
    .contains(&program.to_lowercase().as_str())
}

struct Held(HANDLE);
impl Drop for Held {
    fn drop(&mut self) {
        let _ = unsafe { CloseHandle(self.0) };
    }
}

fn process_of(hwnd: HWND) -> u32 {
    let mut pid = 0;
    unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
    pid
}

fn title_of(hwnd: HWND) -> String {
    let mut text = [0_u16; 200];
    let length = usize::try_from(unsafe { GetWindowTextW(hwnd, &mut text) }).unwrap_or(0);
    String::from_utf16_lossy(&text[..length])
        .chars()
        .filter(|c| !c.is_control())
        .collect()
}

fn place(hwnd: HWND) -> Place {
    let pid = process_of(hwnd);
    let mut found = Place {
        title: title_of(hwnd),
        own: pid == std::process::id(),
        elevated: true,
        ..Default::default()
    };
    unsafe {
        let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).map(Held)
        else {
            return found;
        };
        let mut path = [0_u16; 1024];
        let mut length = path.len() as u32;
        if QueryFullProcessImageNameW(
            process.0,
            PROCESS_NAME_WIN32,
            PWSTR(path.as_mut_ptr()),
            &mut length,
        )
        .is_ok()
        {
            let path = String::from_utf16_lossy(&path[..length as usize]);
            path.rsplit('\\')
                .next()
                .unwrap_or_default()
                .clone_into(&mut found.program);
        }
        let mut token = HANDLE::default();
        if OpenProcessToken(process.0, TOKEN_QUERY, &mut token).is_ok() {
            let token = Held(token);
            let mut state = TOKEN_ELEVATION::default();
            let mut size = 0;
            if GetTokenInformation(
                token.0,
                TokenElevation,
                Some((&raw mut state).cast()),
                size_of::<TOKEN_ELEVATION>() as u32,
                &mut size,
            )
            .is_ok()
            {
                found.elevated = state.TokenIsElevated != 0
                    && !(cfg!(test) && std::env::var_os("GENYXO_HANDS_LAB").is_some());
            }
        }
    }
    found
}

pub(crate) fn calm() -> Option<u32> {
    let program = front_place().program.to_lowercase();
    if program.is_empty() || ["lockapp.exe", "logonui.exe"].contains(&program.as_str()) {
        return None;
    }
    let mut last = LASTINPUTINFO {
        cbSize: size_of::<LASTINPUTINFO>() as u32,
        dwTime: 0,
    };
    unsafe { GetLastInputInfo(&mut last) }.ok().ok()?;
    Some(unsafe { GetTickCount() }.wrapping_sub(last.dwTime) / 1_000)
}

pub(crate) fn front_place() -> Place {
    place(unsafe { GetForegroundWindow() })
}

fn whole(at: Point) -> POINT {
    POINT {
        x: at.0.round() as i32,
        y: at.1.round() as i32,
    }
}

pub(crate) fn place_at(at: Point) -> Place {
    place(unsafe { GetAncestor(WindowFromPoint(whole(at)), GA_ROOT) })
}

fn automation() -> Option<IUIAutomation2> {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let found: IUIAutomation2 =
            CoCreateInstance(&CUIAutomation8, None, CLSCTX_INPROC_SERVER).ok()?;
        found.SetConnectionTimeout(PATIENCE).ok()?;
        found.SetTransactionTimeout(PATIENCE).ok()?;
        Some(found)
    }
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

pub(crate) fn names_at(at: Point) -> Vec<String> {
    let mut found = Vec::new();
    unsafe {
        let Some(automation) = automation() else {
            return found;
        };
        let Ok(walker) = automation.ControlViewWalker() else {
            return found;
        };
        let mut next = automation.ElementFromPoint(whole(at)).ok();
        while let Some(element) = next {
            if let Ok(name) = element.CurrentName() {
                let name = clean(&name.to_string(), 100);
                if found.len() < NEAR_NAMES || (!name.is_empty() && !found.contains(&name)) {
                    found.push(name);
                }
            }
            if found.len() == 8 {
                break;
            }
            next = walker.GetParentElement(&element).ok();
        }
    }
    found
}

pub(crate) fn focus() -> Focus {
    let read = || unsafe {
        let element = automation()?.GetFocusedElement().ok()?;
        let kind = element.CurrentControlType().ok()?;
        let writable = element
            .GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId)
            .is_ok_and(|value| value.CurrentIsReadOnly().is_ok_and(|only| !only.as_bool()));
        Some(Focus {
            name: element
                .CurrentName()
                .map(|name| clean(&name.to_string(), 100))
                .unwrap_or_default(),
            editable: writable
                || [
                    UIA_EditControlTypeId,
                    UIA_DocumentControlTypeId,
                    UIA_ComboBoxControlTypeId,
                ]
                .contains(&kind),
            secret: element.CurrentIsPassword().map_or(true, |on| on.as_bool()),
        })
    };
    read().unwrap_or(Focus {
        secret: true,
        ..Default::default()
    })
}

pub(crate) fn mark_at(at: Point) -> Option<Mark> {
    let mut named = String::new();
    unsafe {
        let automation = automation()?;
        let walker = automation.ControlViewWalker().ok()?;
        let mut next = automation.ElementFromPoint(whole(at)).ok();
        for _ in 0..6 {
            let Some(element) = next else { break };
            let name = element
                .CurrentName()
                .map(|name| clean(&name.to_string(), 100))
                .unwrap_or_default();
            if named.is_empty() {
                named.clone_from(&name);
            }
            if let Some(kind) = element.CurrentControlType().ok().and_then(kind_name) {
                let secret = element.CurrentIsPassword().map_or(true, |on| on.as_bool());
                return Some(Mark {
                    kind: if secret { "password" } else { kind },
                    name: if name.is_empty() { named } else { name },
                });
            }
            next = walker.GetParentElement(&element).ok();
        }
    }
    Some(Mark {
        kind: "",
        name: named,
    })
}

pub(crate) fn field() -> Option<Field> {
    unsafe {
        let element = automation()?.GetFocusedElement().ok()?;
        let kind = element.CurrentControlType().ok()?;
        let secret = element.CurrentIsPassword().map_or(true, |on| on.as_bool());
        let holder = element
            .GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId)
            .ok()
            .filter(|value| value.CurrentIsReadOnly().is_ok_and(|only| !only.as_bool()));
        let written = || -> Option<String> {
            let pattern = element
                .GetCurrentPatternAs::<IUIAutomationTextPattern>(UIA_TextPatternId)
                .ok()?;
            let text = pattern.DocumentRange().ok()?.GetText(MAX_VALUE as i32);
            Some(text.ok()?.to_string())
        };
        let edited = [UIA_EditControlTypeId, UIA_DocumentControlTypeId].contains(&kind);
        if holder.is_none() && !edited {
            return None;
        }
        let value = if secret {
            String::new()
        } else {
            match &holder {
                Some(value) => value.CurrentValue().ok()?.to_string(),
                None => written()?,
            }
        };
        Some(Field {
            name: element
                .CurrentName()
                .map(|name| clean(&name.to_string(), 100))
                .unwrap_or_default(),
            value: clean(&value, MAX_VALUE),
            secret,
            long: kind == UIA_DocumentControlTypeId || value.contains(['\n', '\r']),
        })
    }
}

pub(crate) fn keys_down() -> Option<String> {
    let down = |key: VIRTUAL_KEY| unsafe { GetAsyncKeyState(i32::from(key.0)) } < 0;
    if !down(VK_CONTROL) {
        return down(VK_RETURN).then(|| "Enter".into());
    }
    if down(VK_MENU) {
        return None;
    }
    let shift = if down(VK_SHIFT) { "Shift+" } else { "" };
    ('A'..='Z')
        .chain('0'..='9')
        .find(|letter| down(VIRTUAL_KEY(*letter as u16)))
        .map(|letter| format!("Ctrl+{shift}{letter}"))
}

fn kind_name(kind: UIA_CONTROLTYPE_ID) -> Option<&'static str> {
    [
        (UIA_ButtonControlTypeId, "button"),
        (UIA_SplitButtonControlTypeId, "button"),
        (UIA_EditControlTypeId, "field"),
        (UIA_DocumentControlTypeId, "document"),
        (UIA_ComboBoxControlTypeId, "select"),
        (UIA_CheckBoxControlTypeId, "checkbox"),
        (UIA_RadioButtonControlTypeId, "radio"),
        (UIA_HyperlinkControlTypeId, "link"),
        (UIA_ListItemControlTypeId, "item"),
        (UIA_DataItemControlTypeId, "item"),
        (UIA_TreeItemControlTypeId, "item"),
        (UIA_MenuItemControlTypeId, "menu"),
        (UIA_TabItemControlTypeId, "tab"),
        (UIA_SliderControlTypeId, "slider"),
    ]
    .iter()
    .find(|(id, _)| *id == kind)
    .map(|(_, name)| *name)
}

fn item(element: &IUIAutomationElement, frame: &Frame) -> Option<Item> {
    unsafe {
        let kind = kind_name(element.CachedControlType().ok()?)?;
        let RECT {
            left,
            top,
            right,
            bottom,
        } = element.CachedBoundingRectangle().ok()?;
        let area = [
            (f64::from(left) - frame.left) / frame.scale,
            (f64::from(top) - frame.top) / frame.scale,
            f64::from(right - left) / frame.scale,
            f64::from(bottom - top) / frame.scale,
        ];
        let middle = (area[0] + area[2] / 2.0, area[1] + area[3] / 2.0);
        if area[2] < 4.0
            || area[3] < 4.0
            || !(0.0..frame.width).contains(&middle.0)
            || !(0.0..frame.height).contains(&middle.1)
        {
            return None;
        }
        let secret = element.CachedIsPassword().map_or(true, |on| on.as_bool());
        let typed = matches!(kind, "field" | "select" | "document");
        let name = clean(&element.CachedName().ok()?.to_string(), 100);
        if name.is_empty() && !typed {
            return None;
        }
        let value = if secret || !matches!(kind, "field" | "select") {
            String::new()
        } else {
            element
                .GetCachedPropertyValue(UIA_ValueValuePropertyId)
                .map(|value| clean(&value.to_string(), 80))
                .unwrap_or_default()
        };
        Some(Item {
            kind: if secret { "password" } else { kind },
            name,
            value,
            area,
        })
    }
}

fn items(hwnd: HWND, frame: &Frame) -> Vec<Item> {
    let read = || unsafe {
        let automation = automation()?;
        let wanted = automation.CreateCacheRequest().ok()?;
        for property in [
            UIA_NamePropertyId,
            UIA_ControlTypePropertyId,
            UIA_BoundingRectanglePropertyId,
            UIA_IsPasswordPropertyId,
            UIA_ValueValuePropertyId,
        ] {
            wanted.AddProperty(property).ok()?;
        }
        let shown = automation
            .CreatePropertyCondition(UIA_IsOffscreenPropertyId, &false.into())
            .ok()?;
        let control = automation.ControlViewCondition().ok()?;
        let both = automation.CreateAndCondition(&shown, &control).ok()?;
        let found = automation
            .ElementFromHandle(hwnd)
            .ok()?
            .FindAllBuildCache(TreeScope_Descendants, &both, &wanted)
            .ok()?;
        Some(
            (0..found.Length().ok()?)
                .filter_map(|index| item(&found.GetElement(index).ok()?, frame))
                .take(MAX_ITEMS)
                .collect(),
        )
    };
    read().unwrap_or_default()
}

fn others() -> Vec<(isize, String)> {
    screen::shown_windows()
        .into_iter()
        .filter(|(hwnd, _)| {
            let place = place(HWND(*hwnd as *mut _));
            !place.own && !place.elevated && !closed_app(&place.program) && within(&place.program)
        })
        .collect()
}

pub(crate) fn running() -> Vec<String> {
    screen::shown_windows()
        .into_iter()
        .map(|(hwnd, _)| place(HWND(hwnd as *mut _)))
        .filter(|place| !place.own && !place.elevated)
        .map(|place| place.program)
        .collect()
}

pub(crate) fn front_area() -> Option<[f64; 4]> {
    screen::frame_of(unsafe { GetForegroundWindow() })
}

pub(crate) fn secrets_shown() -> bool {
    screen::shown_windows().iter().any(|(hwnd, _)| {
        let place = place(HWND(*hwnd as *mut _));
        [
            "1password",
            "bitwarden",
            "keepass",
            "lastpass",
            "dashlane",
            "enpass",
            "nordpass",
            "roboform",
            "protonpass",
            "authenticator",
        ]
        .iter()
        .any(|name| place.program.to_lowercase().contains(name))
    })
}

fn raise(hwnd: isize) {
    let hwnd = HWND(hwnd as *mut _);
    let _ = send(&[mouse(MOUSEEVENTF_MOVE, 0, 0, 0)]);
    unsafe {
        if windows::Win32::UI::WindowsAndMessaging::IsIconic(hwnd).as_bool() {
            let _ = windows::Win32::UI::WindowsAndMessaging::ShowWindow(
                hwnd,
                windows::Win32::UI::WindowsAndMessaging::SW_RESTORE,
            );
        }
        let _ = SetForegroundWindow(hwnd);
    }
    std::thread::sleep(Duration::from_millis(220));
}

pub(crate) fn look(window: &WebviewWindow) -> Reply<View> {
    let front = unsafe { GetForegroundWindow() };
    let windows = others();
    if (front.is_invalid() || process_of(front) == std::process::id())
        && let Some((hwnd, _)) = windows.first()
    {
        raise(*hwnd);
    }
    let front = unsafe { GetForegroundWindow() };
    if front.is_invalid() {
        return Err("closed");
    }
    cover_near(window, front);
    let (screen, area) = screen::screen_of(front).ok_or(REFUSED)?;
    let dpi = window
        .hwnd()
        .map(|hwnd| unsafe { GetDpiForWindow(HWND(hwnd.0)) })
        .unwrap_or(96)
        .max(96);
    let scale = f64::from(dpi) / 96.0;
    let frame = Frame {
        screen,
        left: f64::from(area.left),
        top: f64::from(area.top),
        width: f64::from(area.right - area.left) / scale,
        height: f64::from(area.bottom - area.top) / scale,
        scale,
    };
    let place = place(front);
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
        items: items(front, &frame),
        place,
        windows: windows
            .into_iter()
            .map(|(_, title)| title)
            .take(20)
            .collect(),
    })
}

fn mouse(flags: MOUSE_EVENT_FLAGS, x: i32, y: i32, data: i32) -> INPUT {
    INPUT {
        r#type: INPUT_MOUSE,
        Anonymous: INPUT_0 {
            mi: MOUSEINPUT {
                dx: x,
                dy: y,
                mouseData: data.cast_unsigned(),
                dwFlags: flags,
                time: 0,
                dwExtraInfo: OURS,
            },
        },
    }
}

fn key(code: VIRTUAL_KEY, up: bool) -> INPUT {
    let extended = (0x21..=0x2e).contains(&code.0) || code == VK_LWIN;
    let mut flags = KEYBD_EVENT_FLAGS(0);
    if extended {
        flags |= KEYEVENTF_EXTENDEDKEY;
    }
    if up {
        flags |= KEYEVENTF_KEYUP;
    }
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: code,
                wScan: 0,
                dwFlags: flags,
                time: 0,
                dwExtraInfo: OURS,
            },
        },
    }
}

fn send(inputs: &[INPUT]) -> Reply<()> {
    let sent = unsafe { SendInput(inputs, size_of::<INPUT>() as i32) };
    (sent as usize == inputs.len())
        .then_some(())
        .ok_or("blocked")
}

fn jump(at: Point) -> Reply<()> {
    let metric = |index| f64::from(unsafe { GetSystemMetrics(index) });
    let (left, top) = (metric(SM_XVIRTUALSCREEN), metric(SM_YVIRTUALSCREEN));
    let (width, height) = (metric(SM_CXVIRTUALSCREEN), metric(SM_CYVIRTUALSCREEN));
    let part = |value: f64, start: f64, size: f64| {
        (((value - start + 0.5) * 65_536.0 / size) as i32).clamp(0, 65_535)
    };
    send(&[mouse(
        MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK,
        part(at.0, left, width),
        part(at.1, top, height),
        0,
    )])
}

fn glide(to: Point, time: Duration) -> Reply<()> {
    let mut start = POINT::default();
    unsafe { GetCursorPos(&mut start) }.map_err(|_| REFUSED)?;
    let from = (f64::from(start.x), f64::from(start.y));
    let began = Instant::now();
    loop {
        if !alive() {
            return Err("stopped");
        }
        let part = (began.elapsed().as_secs_f64() / time.as_secs_f64()).min(1.0);
        let eased = 1.0 - (1.0 - part).powi(3);
        jump((
            from.0 + (to.0 - from.0) * eased,
            from.1 + (to.1 - from.1) * eased,
        ))?;
        if part >= 1.0 {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(8));
    }
}

pub(crate) fn click(at: Point, button: Button, count: u32) -> Reply<()> {
    glide(at, GLIDE)?;
    let (down, up) = match button {
        Button::Left => (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP),
        Button::Right => (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP),
    };
    for _ in 0..count {
        send(&[mouse(down, 0, 0, 0)])?;
        std::thread::sleep(Duration::from_millis(40));
        send(&[mouse(up, 0, 0, 0)])?;
        std::thread::sleep(Duration::from_millis(40));
    }
    Ok(())
}

pub(crate) fn drag(from: Point, to: Point) -> Reply<()> {
    glide(from, GLIDE)?;
    send(&[mouse(MOUSEEVENTF_LEFTDOWN, 0, 0, 0)])?;
    std::thread::sleep(Duration::from_millis(120));
    let moved = glide(to, Duration::from_millis(500));
    std::thread::sleep(Duration::from_millis(80));
    send(&[mouse(MOUSEEVENTF_LEFTUP, 0, 0, 0)])?;
    moved
}

pub(crate) fn scroll(at: Point, lines: i32) -> Reply<()> {
    glide(at, GLIDE)?;
    for _ in 0..lines.abs() {
        if !alive() {
            return Err("stopped");
        }
        send(&[mouse(MOUSEEVENTF_WHEEL, 0, 0, -40 * lines.signum())])?;
        std::thread::sleep(Duration::from_millis(12));
    }
    Ok(())
}

pub(crate) fn write(text: &str) -> Reply<()> {
    let target = unsafe { GetForegroundWindow() };
    let symbols: Vec<char> = text.replace("\r\n", "\n").chars().collect();
    let pause = Duration::from_millis((2_400 / symbols.len().max(1) as u64).clamp(4, 28));
    for symbol in symbols {
        if !alive() {
            return Err("stopped");
        }
        if unsafe { GetForegroundWindow() } != target {
            return Err("moved");
        }
        match symbol {
            '\n' => send(&[key(VIRTUAL_KEY(0x0d), false), key(VIRTUAL_KEY(0x0d), true)])?,
            '\t' => send(&[key(VIRTUAL_KEY(0x09), false), key(VIRTUAL_KEY(0x09), true)])?,
            _ => send(&super::keys::strokes(symbol.encode_utf8(&mut [0; 4]), OURS))?,
        }
        std::thread::sleep(pause);
    }
    Ok(())
}

fn code(name: &str) -> Option<VIRTUAL_KEY> {
    let number = match name {
        "enter" => 0x0d,
        "escape" => 0x1b,
        "tab" => 0x09,
        "space" => 0x20,
        "backspace" => 0x08,
        "delete" => 0x2e,
        "up" => 0x26,
        "down" => 0x28,
        "left" => 0x25,
        "right" => 0x27,
        "home" => 0x24,
        "end" => 0x23,
        "pageup" => 0x21,
        "pagedown" => 0x22,
        "win" => 0x5b,
        _ => match name
            .strip_prefix('f')
            .and_then(|rest| rest.parse::<u16>().ok())
        {
            Some(number @ 1..=12) => 0x6f + number,
            _ => u16::from(name.as_bytes().first()?.to_ascii_uppercase()),
        },
    };
    Some(VIRTUAL_KEY(number))
}

pub(crate) fn press(keys: &Combo) -> Reply<()> {
    let mut held = Vec::new();
    if keys.main || keys.control {
        held.push(VK_CONTROL);
    }
    if keys.alt {
        held.push(VK_MENU);
    }
    if keys.shift {
        held.push(VK_SHIFT);
    }
    if keys.system {
        held.push(VK_LWIN);
    }
    held.push(code(&keys.key).ok_or(REFUSED)?);
    let inputs: Vec<INPUT> = held
        .iter()
        .map(|code| key(*code, false))
        .chain(held.iter().rev().map(|code| key(*code, true)))
        .collect();
    send(&inputs)
}

fn programs() -> Option<Vec<(String, String)>> {
    let text = |item: &IShellItem, form: SIGDN| unsafe {
        let raw = item.GetDisplayName(form).ok()?;
        let text = raw.to_string().ok();
        windows::Win32::System::Com::CoTaskMemFree(Some(raw.0.cast()));
        text
    };
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let folder: IShellItem =
            SHGetKnownFolderItem(&FOLDERID_AppsFolder, KF_FLAG_DEFAULT, None).ok()?;
        let list: IEnumShellItems = folder.BindToHandler(None, &BHID_EnumItems).ok()?;
        let mut found = Vec::new();
        loop {
            let mut next = [None];
            let mut count = 0;
            if list.Next(&mut next, Some(&mut count)).is_err() || count == 0 {
                return Some(found);
            }
            if let [Some(item)] = &next
                && let (Some(name), Some(id)) = (
                    text(item, SIGDN_NORMALDISPLAY),
                    text(item, SIGDN_PARENTRELATIVEPARSING),
                )
            {
                found.push((name, id));
            }
        }
    }
}

pub(crate) fn open_app(name: &str) -> Reply<Result<String, Vec<String>>> {
    let list: Vec<(String, String)> = programs()
        .ok_or(REFUSED)?
        .into_iter()
        .filter(|(name, id)| {
            let file = id.rsplit(['\\', '!']).next().unwrap_or(id);
            !closed_app(name)
                && !closed_app(file)
                && !closed_app(id)
                && !id.contains("://")
                && may_open(name, id)
        })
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
    let id = &list
        .iter()
        .find(|(name, _)| name == found)
        .ok_or(REFUSED)?
        .1;
    let _ = send(&[mouse(MOUSEEVENTF_MOVE, 0, 0, 0)]);
    let result = unsafe {
        ShellExecuteW(
            None,
            w!("open"),
            &HSTRING::from(format!("shell:AppsFolder\\{id}")),
            None,
            None,
            SW_SHOWNORMAL,
        )
    };
    if result.0 as isize <= 32 {
        return Err("blocked");
    }
    Ok(Ok(found.clone()))
}

pub(crate) fn switch_to(title: &str) -> Reply<Result<Place, Vec<String>>> {
    let list = others();
    let names: Vec<String> = list.iter().map(|(_, title)| title.clone()).collect();
    let Some(found) = closest(title, &names) else {
        return Ok(Err(names.into_iter().take(12).collect()));
    };
    let hwnd = list
        .iter()
        .find(|(_, title)| title == found)
        .ok_or(REFUSED)?
        .0;
    raise(hwnd);
    if unsafe { GetForegroundWindow() }.0 as isize != hwnd {
        return Err("the window did not come forward");
    }
    Ok(Ok(place(HWND(hwnd as *mut _))))
}

static LAST: Mutex<Option<(i32, i32)>> = Mutex::new(None);
static THREAD: AtomicU32 = AtomicU32::new(0);

unsafe extern "system" fn on_mouse(code: i32, kind: WPARAM, data: LPARAM) -> LRESULT {
    if code >= 0 {
        let event = unsafe { &*(data.0 as *const MSLLHOOKSTRUCT) };
        if let Ok(mut last) = LAST.try_lock() {
            let ours = event.dwExtraInfo == OURS;
            if kind.0 as u32 == WM_MOUSEMOVE {
                let distance = last.map_or(0, |(x, y)| {
                    (event.pt.x - x).unsigned_abs() + (event.pt.y - y).unsigned_abs()
                });
                if !ours {
                    person_moved(u64::from(distance));
                }
                *last = Some((event.pt.x, event.pt.y));
            } else if !ours {
                person_pressed(false);
            }
        }
    }
    unsafe { CallNextHookEx(None, code, kind, data) }
}

unsafe extern "system" fn on_key(code: i32, kind: WPARAM, data: LPARAM) -> LRESULT {
    if code >= 0 && matches!(kind.0 as u32, WM_KEYDOWN | WM_SYSKEYDOWN) {
        let event = unsafe { &*(data.0 as *const KBDLLHOOKSTRUCT) };
        if event.dwExtraInfo != OURS && !(0xa6..=0xb7).contains(&event.vkCode) {
            person_pressed(event.vkCode == u32::from(VK_ESCAPE.0));
        }
    }
    unsafe { CallNextHookEx(None, code, kind, data) }
}

pub(crate) fn watch() -> Reply<()> {
    unwatch();
    let (ready, started) = channel();
    std::thread::Builder::new()
        .name("genyxo-hands".into())
        .spawn(move || unsafe {
            let mut message = MSG::default();
            let _ = PeekMessageW(&mut message, None, WM_APP, WM_APP, PM_NOREMOVE);
            let mouse = SetWindowsHookExW(WH_MOUSE_LL, Some(on_mouse), None, 0);
            let keys = SetWindowsHookExW(WH_KEYBOARD_LL, Some(on_key), None, 0);
            let both = mouse.is_ok() && keys.is_ok();
            if let Ok(mut last) = LAST.lock() {
                let mut at = POINT::default();
                *last = GetCursorPos(&mut at).ok().map(|()| (at.x, at.y));
            }
            THREAD.store(GetCurrentThreadId(), Ordering::Release);
            let _ = ready.send(both);
            while both && GetMessageW(&mut message, None, 0, 0).0 > 0 {}
            for hook in [mouse, keys].into_iter().flatten() {
                let _ = UnhookWindowsHookEx(hook);
            }
        })
        .map_err(|_| REFUSED)?;
    match started.recv_timeout(Duration::from_secs(2)) {
        Ok(true) => Ok(()),
        _ => Err(REFUSED),
    }
}

pub(crate) fn unwatch() {
    let thread = THREAD.swap(0, Ordering::AcqRel);
    if thread != 0 {
        let _ = unsafe { PostThreadMessageW(thread, WM_QUIT, WPARAM(0), LPARAM(0)) };
    }
}

#[cfg(test)]
pub(crate) fn seen_now() -> Option<(Frame, Vec<Item>)> {
    use windows::Win32::UI::HiDpi::{
        DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, SetProcessDpiAwarenessContext,
    };
    let _ = unsafe { SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) };
    let front = unsafe { GetForegroundWindow() };
    let (screen, area) = screen::screen_of(front)?;
    let frame = Frame {
        screen,
        left: f64::from(area.left),
        top: f64::from(area.top),
        width: f64::from(area.right - area.left),
        height: f64::from(area.bottom - area.top),
        scale: 1.0,
    };
    Some((frame, items(front, &frame)))
}

#[cfg(test)]
pub(crate) fn nudge() {
    for _ in 0..3 {
        let mut stranger = mouse(MOUSEEVENTF_MOVE, 60, 60, 0);
        stranger.Anonymous.mi.dwExtraInfo = 0;
        let _ = send(&[stranger]);
        std::thread::sleep(Duration::from_millis(30));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn named_keys_have_their_codes() {
        assert_eq!(code("t"), Some(VIRTUAL_KEY(0x54)));
        assert_eq!(code("7"), Some(VIRTUAL_KEY(0x37)));
        assert_eq!(code("f5"), Some(VIRTUAL_KEY(0x74)));
        assert_eq!(code("f"), Some(VIRTUAL_KEY(0x46)));
        for name in crate::pet_hands::NAMED {
            assert!(code(name).is_some(), "{name}");
        }
    }

    #[test]
    fn installed_programs_are_listed_with_their_ids() {
        let Some(list) = programs() else {
            return;
        };
        assert!(
            list.iter()
                .all(|(name, id)| !name.is_empty() && !id.is_empty())
        );
    }
}
