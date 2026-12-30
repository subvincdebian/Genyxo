use crate::browser_view::{Change, Keep, Seen, Stroke, strokes};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::{Value, json};
use std::{cell::RefCell, rc::Rc};
use tauri::WebviewWindow;
use webview2_com::{
    AcceleratorKeyPressedEventHandler, CallDevToolsProtocolMethodCompletedHandler,
    FaviconChangedEventHandler, GetFaviconCompletedHandler,
    GetNonDefaultPermissionSettingsCompletedHandler, HistoryChangedEventHandler,
    Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_FAVICON_IMAGE_FORMAT_PNG, COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN,
        COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN, COREWEBVIEW2_PERMISSION_KIND,
        COREWEBVIEW2_PERMISSION_KIND_AUTOPLAY, COREWEBVIEW2_PERMISSION_KIND_CAMERA,
        COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ, COREWEBVIEW2_PERMISSION_KIND_GEOLOCATION,
        COREWEBVIEW2_PERMISSION_KIND_MICROPHONE,
        COREWEBVIEW2_PERMISSION_KIND_MULTIPLE_AUTOMATIC_DOWNLOADS,
        COREWEBVIEW2_PERMISSION_KIND_NOTIFICATIONS, COREWEBVIEW2_PERMISSION_STATE_ALLOW,
        COREWEBVIEW2_PERMISSION_STATE_DEFAULT, COREWEBVIEW2_PERMISSION_STATE_DENY,
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL, COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT,
        COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL, ICoreWebView2, ICoreWebView2_8,
        ICoreWebView2_13, ICoreWebView2_15, ICoreWebView2_22, ICoreWebView2Profile4,
        ICoreWebView2Settings4,
    },
    NavigationCompletedEventHandler, NavigationStartingEventHandler, ProcessFailedEventHandler,
    SetPermissionStateCompletedHandler, SourceChangedEventHandler,
    WebResourceRequestedEventHandler, take_pwstr,
};
use windows::{
    Win32::{
        System::Com::IStream,
        UI::Input::KeyboardAndMouse::{GetKeyState, VK_CONTROL, VK_MENU, VK_SHIFT},
    },
    core::{BOOL, HSTRING, Interface, PWSTR},
};
use wry::{
    NewWindowOpener, NewWindowResponse, WebContext, WebView, WebViewBuilder,
    WebViewBuilderExtWindows, WebViewExtWindows,
};

const WORLD: &str = "genyxo";
const ICON: usize = 256 * 1024;
pub(crate) type Told<T> = Box<dyn FnOnce(Option<T>)>;
pub(crate) type Reach = Rc<dyn Fn(&str, &str) -> bool>;

pub(crate) fn dress<'a>(
    builder: WebViewBuilder<'a>,
    opener: Option<NewWindowOpener>,
    keep: Keep,
    tab: &str,
) -> WebViewBuilder<'a> {
    let builder = builder.with_additional_browser_args("--disable-features=msWebOOUI,msPdfOOUI");
    let builder = match keep {
        Keep::Always => builder,
        Keep::Quit => builder.with_incognito(true).with_profile_name("visit"),
        Keep::Tab => builder
            .with_incognito(true)
            .with_profile_name(tab.replace(':', "-")),
    };
    match opener {
        Some(opener) => builder.with_environment(opener.environment),
        None => builder,
    }
}

pub(crate) fn context(folder: std::path::PathBuf) -> WebContext {
    WebContext::new(Some(folder))
}

pub(crate) fn answer(view: &WebView) -> NewWindowResponse {
    NewWindowResponse::Create {
        webview: view.webview(),
    }
}

fn cdp(core: &ICoreWebView2, method: &str, input: &Value, told: Told<Value>) {
    let mut told = Some(told);
    let done = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |code, text| {
        if let Some(told) = told.take() {
            told(
                code.ok()
                    .and_then(|()| serde_json::from_str::<Value>(&text).ok()),
            );
        }
        Ok(())
    }));
    let _ = unsafe {
        core.CallDevToolsProtocolMethod(
            &HSTRING::from(method),
            &HSTRING::from(input.to_string()),
            &done,
        )
    };
}

pub(crate) fn run(view: &WebView, source: &str, told: Told<String>) {
    let core = view.webview();
    let source = source.to_owned();
    cdp(
        &view.webview(),
        "Page.getFrameTree",
        &json!({}),
        Box::new(move |tree| {
            let Some(frame) = tree.and_then(|tree| {
                tree.pointer("/frameTree/frame/id")?
                    .as_str()
                    .map(str::to_owned)
            }) else {
                return told(None);
            };
            let next = core.clone();
            cdp(
                &core,
                "Page.createIsolatedWorld",
                &json!({ "frameId": frame, "worldName": WORLD }),
                Box::new(move |world| {
                    let Some(id) = world.and_then(|world| world["executionContextId"].as_i64())
                    else {
                        return told(None);
                    };
                    cdp(
                        &next,
                        "Runtime.evaluate",
                        &json!({
                            "expression": format!("(async()=>{{{source}}})()"),
                            "contextId": id,
                            "awaitPromise": true,
                            "returnByValue": true,
                        }),
                        Box::new(move |found| {
                            told(found.and_then(|found| {
                                found.pointer("/result/value")?.as_str().map(str::to_owned)
                            }));
                        }),
                    );
                }),
            );
        }),
    );
}

pub(crate) fn read(view: &WebView, source: &str, told: Told<String>) {
    cdp(
        &view.webview(),
        "Runtime.evaluate",
        &json!({ "expression": source, "returnByValue": true, "timeout": 1500 }),
        Box::new(move |found| {
            told(
                found.and_then(|found| found.pointer("/result/value")?.as_str().map(str::to_owned)),
            );
        }),
    );
}

pub(crate) fn mute(view: &WebView, on: bool) -> bool {
    view.webview()
        .cast::<ICoreWebView2_8>()
        .and_then(|core| unsafe { core.SetIsMuted(on) })
        .is_ok()
}

pub(crate) fn sounds(view: &WebView) -> bool {
    let mut on = BOOL::default();
    view.webview()
        .cast::<ICoreWebView2_8>()
        .and_then(|core| unsafe { core.IsDocumentPlayingAudio(&raw mut on) })
        .is_err()
        || on.as_bool()
}

pub(crate) fn house(view: &WebView, window: &WebviewWindow) -> bool {
    window
        .hwnd()
        .is_ok_and(|hwnd| view.reparent(hwnd.0 as isize).is_ok())
}

const KINDS: [(&str, COREWEBVIEW2_PERMISSION_KIND); 7] = [
    ("camera", COREWEBVIEW2_PERMISSION_KIND_CAMERA),
    ("microphone", COREWEBVIEW2_PERMISSION_KIND_MICROPHONE),
    ("location", COREWEBVIEW2_PERMISSION_KIND_GEOLOCATION),
    ("notifications", COREWEBVIEW2_PERMISSION_KIND_NOTIFICATIONS),
    ("clipboard", COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ),
    (
        "downloads",
        COREWEBVIEW2_PERMISSION_KIND_MULTIPLE_AUTOMATIC_DOWNLOADS,
    ),
    ("autoplay", COREWEBVIEW2_PERMISSION_KIND_AUTOPLAY),
];

fn profile(view: &WebView) -> windows::core::Result<ICoreWebView2Profile4> {
    unsafe { view.webview().cast::<ICoreWebView2_13>()?.Profile() }?.cast()
}

fn text(read: impl FnOnce(*mut PWSTR) -> windows::core::Result<()>) -> String {
    let mut value = PWSTR::null();
    match read(&raw mut value) {
        Ok(()) => take_pwstr(value),
        Err(_) => String::new(),
    }
}

pub(crate) fn permits(view: &WebView, told: Box<dyn FnOnce(Vec<Value>)>) {
    let Ok(profile) = profile(view) else {
        return told(Vec::new());
    };
    let done =
        GetNonDefaultPermissionSettingsCompletedHandler::create(Box::new(move |code, list| {
            let mut found = Vec::new();
            if let (Ok(()), Some(list)) = (code, list) {
                let mut count = 0;
                unsafe { list.Count(&raw mut count)? };
                for index in 0..count.min(500) {
                    let entry = unsafe { list.GetValueAtIndex(index)? };
                    let (mut kind, mut state) = Default::default();
                    unsafe {
                        entry.PermissionKind(&raw mut kind)?;
                        entry.PermissionState(&raw mut state)?;
                    }
                    if let Some((name, _)) = KINDS.iter().find(|(_, known)| *known == kind) {
                        found.push(json!({
                            "origin": text(|value| unsafe { entry.PermissionOrigin(value) }),
                            "kind": name,
                            "allow": state == COREWEBVIEW2_PERMISSION_STATE_ALLOW,
                        }));
                    }
                }
            }
            told(found);
            Ok(())
        }));
    let _ = unsafe { profile.GetNonDefaultPermissionSettings(&done) };
}

pub(crate) fn permit(
    view: &WebView,
    origin: &str,
    kind: &str,
    allow: Option<bool>,
    told: Told<()>,
) {
    let (Some((_, kind)), Ok(profile)) =
        (KINDS.iter().find(|(name, _)| *name == kind), profile(view))
    else {
        return told(None);
    };
    let state = match allow {
        Some(true) => COREWEBVIEW2_PERMISSION_STATE_ALLOW,
        Some(false) => COREWEBVIEW2_PERMISSION_STATE_DENY,
        None => COREWEBVIEW2_PERMISSION_STATE_DEFAULT,
    };
    let done = SetPermissionStateCompletedHandler::create(Box::new(move |code| {
        told(code.ok());
        Ok(())
    }));
    let _ = unsafe { profile.SetPermissionState(*kind, &HSTRING::from(origin), state, &done) };
}

const NEAR: [&str; 8] = [
    "http*://localhost*",
    "http*://*.localhost*",
    "http*://*.local*",
    "http*://10.*",
    "http*://127.*",
    "http*://169.254.*",
    "http*://1*.*.*.*",
    "http*://[*",
];

pub(crate) fn guard(view: &WebView, may: Reach) -> windows::core::Result<()> {
    let core = view.webview();
    let going = Rc::new(RefCell::new(String::new()));
    let mut token = 0;
    unsafe {
        let wide = core.cast::<ICoreWebView2_22>()?;
        for pattern in NEAR {
            wide.AddWebResourceRequestedFilterWithRequestSourceKinds(
                &HSTRING::from(pattern),
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
                COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
            )?;
        }
        let next = going.clone();
        core.add_NavigationStarting(
            &NavigationStartingEventHandler::create(Box::new(move |_, args| {
                if let Some(args) = args {
                    *next.borrow_mut() = text(|value| args.Uri(value));
                }
                Ok(())
            })),
            &raw mut token,
        )?;
        let environment = view.environment();
        core.add_WebResourceRequested(
            &WebResourceRequestedEventHandler::create(Box::new(move |core, args| {
                let (Some(core), Some(args)) = (core, args) else {
                    return Ok(());
                };
                let request = args.Request()?;
                let target = text(|value| request.Uri(value));
                let mut context = Default::default();
                args.ResourceContext(&raw mut context)?;
                let own = context == COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT
                    && going.borrow().split('#').next() == target.split('#').next();
                if !own && !may(&text(|value| core.Source(value)), &target) {
                    let refusal = environment.CreateWebResourceResponse(
                        None,
                        403,
                        &HSTRING::from("Blocked"),
                        &HSTRING::new(),
                    )?;
                    args.SetResponse(&refusal)?;
                }
                Ok(())
            })),
            &raw mut token,
        )?;
    }
    Ok(())
}

pub(crate) fn picture(view: &WebView, scale: Option<f64>, told: Told<Vec<u8>>) {
    let core = view.webview();
    let take = move |core: &ICoreWebView2, clip: Option<Value>| {
        let mut input = json!({ "format": "jpeg", "quality": 86, "optimizeForSpeed": true });
        if let Some(clip) = clip {
            input["clip"] = clip;
        }
        cdp(
            core,
            "Page.captureScreenshot",
            &input,
            Box::new(move |found| {
                told(found.and_then(|found| STANDARD.decode(found["data"].as_str()?).ok()));
            }),
        );
    };
    let Some(scale) = scale else {
        return take(&core, None);
    };
    let next = core.clone();
    cdp(
        &core,
        "Page.getLayoutMetrics",
        &json!({}),
        Box::new(move |found| {
            let clip = found.and_then(|found| {
                let part = |name: &str| {
                    found
                        .pointer(&format!("/cssVisualViewport/{name}"))?
                        .as_f64()
                };
                Some(json!({
                    "x": part("pageX")?,
                    "y": part("pageY")?,
                    "width": part("clientWidth")?,
                    "height": part("clientHeight")?,
                    "scale": scale,
                }))
            });
            take(&next, clip);
        }),
    );
}

fn line(core: &ICoreWebView2, mut left: std::vec::IntoIter<(&'static str, Value)>, told: Told<()>) {
    let Some((method, input)) = left.next() else {
        return told(Some(()));
    };
    let next = core.clone();
    cdp(
        core,
        method,
        &input,
        Box::new(move |done| match done {
            Some(_) => line(&next, left, told),
            None => told(None),
        }),
    );
}

pub(crate) fn strike(view: &WebView, stroke: &Stroke, told: Told<()>) {
    match strokes(stroke) {
        Some(steps) => line(&view.webview(), steps.into_iter(), told),
        None => told(None),
    }
}

pub(crate) const TRUSTED: bool = true;

fn bytes_of(stream: &IStream) -> Option<Vec<u8>> {
    let mut bytes = Vec::new();
    let mut part = [0u8; 8192];
    loop {
        let mut size = 0u32;
        let state = unsafe {
            stream.Read(
                part.as_mut_ptr().cast(),
                u32::try_from(part.len()).ok()?,
                Some(&raw mut size),
            )
        };
        state.ok().ok()?;
        if size == 0 {
            return (!bytes.is_empty()).then_some(bytes);
        }
        bytes.extend_from_slice(&part[..size as usize]);
        if bytes.len() > ICON {
            return None;
        }
    }
}

fn icon(core: &ICoreWebView2, tell: Rc<dyn Fn(Change)>) {
    let Ok(core) = core.cast::<ICoreWebView2_15>() else {
        return;
    };
    let done = GetFaviconCompletedHandler::create(Box::new(move |code, stream| {
        let image = code
            .ok()
            .and(stream)
            .and_then(|stream| bytes_of(&stream))
            .map(|bytes| format!("data:image/png;base64,{}", STANDARD.encode(bytes)));
        tell(Change::Icon(image));
        Ok(())
    }));
    let _ = unsafe { core.GetFavicon(COREWEBVIEW2_FAVICON_IMAGE_FORMAT_PNG, &done) };
}

fn shortcut(number: u32) -> Option<&'static str> {
    let down = |key: u16| unsafe { GetKeyState(i32::from(key)) } < 0;
    let (main, shift, alt) = (down(VK_CONTROL.0), down(VK_SHIFT.0), down(VK_MENU.0));
    match (main, shift, alt, number) {
        (true, false, false, 0x54) => Some("new"),
        (true, false, false, 0x57) => Some("close"),
        (true, false, false, 0x4c) | (false, false, true, 0x44) => Some("address"),
        (true, false, false, 0x46) => Some("find"),
        (true, false, false, 0xbe) => Some("panel"),
        (true, false, false, 0x4b) => Some("palette"),
        _ => None,
    }
}

pub(crate) fn watch(view: &WebView, tell: Rc<dyn Fn(Change)>) -> windows::core::Result<()> {
    let core = view.webview();
    let mut token = 0;
    unsafe {
        if let Ok(settings) = core.Settings()?.cast::<ICoreWebView2Settings4>() {
            settings.SetIsPasswordAutosaveEnabled(true)?;
        }
        let say = tell.clone();
        core.add_NavigationStarting(
            &NavigationStartingEventHandler::create(Box::new(move |_, _| {
                say(Change::Loading(true));
                Ok(())
            })),
            &raw mut token,
        )?;
        let say = tell.clone();
        core.add_NavigationCompleted(
            &NavigationCompletedEventHandler::create(Box::new(move |_, args| {
                let mut fine = BOOL::from(true);
                let mut status = Default::default();
                if let Some(args) = args {
                    args.IsSuccess(&raw mut fine)?;
                    args.WebErrorStatus(&raw mut status)?;
                }
                say(Change::Loading(false));
                say(Change::Failed(
                    !fine.as_bool() && status.0 != 14 && status.0 != 0,
                ));
                Ok(())
            })),
            &raw mut token,
        )?;
        let say = tell.clone();
        core.add_SourceChanged(
            &SourceChangedEventHandler::create(Box::new(move |_, _| {
                say(Change::Moved);
                Ok(())
            })),
            &raw mut token,
        )?;
        let say = tell.clone();
        core.add_HistoryChanged(
            &HistoryChangedEventHandler::create(Box::new(move |_, _| {
                say(Change::Moved);
                Ok(())
            })),
            &raw mut token,
        )?;
        let say = tell.clone();
        core.add_ProcessFailed(
            &ProcessFailedEventHandler::create(Box::new(move |_, _| {
                say(Change::Failed(true));
                Ok(())
            })),
            &raw mut token,
        )?;
        if let Ok(wide) = core.cast::<ICoreWebView2_15>() {
            let say = tell.clone();
            wide.add_FaviconChanged(
                &FaviconChangedEventHandler::create(Box::new(move |core, _| {
                    if let Some(core) = core {
                        icon(&core, say.clone());
                    }
                    Ok(())
                })),
                &raw mut token,
            )?;
        }
        view.controller().add_AcceleratorKeyPressed(
            &AcceleratorKeyPressedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let mut kind = Default::default();
                args.KeyEventKind(&raw mut kind)?;
                if kind != COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN
                    && kind != COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN
                {
                    return Ok(());
                }
                let mut number = 0;
                args.VirtualKey(&raw mut number)?;
                if let Some(name) = shortcut(number) {
                    args.SetHandled(true)?;
                    tell(Change::Key(name));
                }
                Ok(())
            })),
            &raw mut token,
        )?;
    }
    Ok(())
}

pub(crate) fn seen(view: &WebView) -> Seen {
    let core = view.webview();
    let (mut back, mut forward) = (BOOL::from(false), BOOL::from(false));
    unsafe {
        let _ = core.CanGoBack(&raw mut back);
        let _ = core.CanGoForward(&raw mut forward);
    }
    Seen {
        back: back.as_bool(),
        forward: forward.as_bool(),
    }
}

pub(crate) fn back(view: &WebView) {
    let _ = unsafe { view.webview().GoBack() };
}
pub(crate) fn forward(view: &WebView) {
    let _ = unsafe { view.webview().GoForward() };
}
pub(crate) fn halt(view: &WebView) {
    let _ = unsafe { view.webview().Stop() };
}

pub(crate) fn forget(view: &WebView, origin: Option<&str>, told: Told<()>) {
    match origin {
        Some(origin) => cdp(
            &view.webview(),
            "Storage.clearDataForOrigin",
            &json!({ "origin": origin, "storageTypes": "all" }),
            Box::new(move |done| told(done.map(|_| ()))),
        ),
        None => told(view.clear_all_browsing_data().ok()),
    }
}
