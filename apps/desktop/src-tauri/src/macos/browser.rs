use crate::browser_view::{Change, Keep, Seen, Stroke};
use block2::RcBlock;
use objc2::{AnyThread, MainThreadMarker, rc::Retained, runtime::AnyObject};
use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage};
use objc2_foundation::{NSArray, NSDictionary, NSError, NSMutableArray, NSNumber, NSString};
use objc2_web_kit::{
    WKContentWorld, WKSnapshotConfiguration, WKWebsiteDataRecord, WKWebsiteDataStore,
};
use serde_json::Value;
use std::{cell::Cell, ptr::NonNull, rc::Rc};
use tauri::{Url, WebviewWindow};
use wry::{
    NewWindowOpener, NewWindowResponse, WebContext, WebView, WebViewBuilder,
    WebViewBuilderExtDarwin, WebViewBuilderExtMacos, WebViewExtMacOS,
};

const STORE: [u8; 16] = *b"genyxo-browser-1";
pub(crate) type Told<T> = Box<dyn FnOnce(Option<T>)>;
pub(crate) type Reach = Rc<dyn Fn(&str, &str) -> bool>;

pub(crate) fn dress<'a>(
    builder: WebViewBuilder<'a>,
    opener: Option<NewWindowOpener>,
    keep: Keep,
    _: &str,
) -> WebViewBuilder<'a> {
    match opener {
        Some(opener) => builder.with_webview_configuration(opener.target_configuration),
        None if keep != Keep::Always => builder.with_incognito(true),
        None => builder.with_data_store_identifier(STORE),
    }
}

pub(crate) fn context(folder: std::path::PathBuf) -> WebContext {
    WebContext::new(Some(folder))
}

pub(crate) fn answer(view: &WebView) -> NewWindowResponse {
    NewWindowResponse::Create {
        webview: Retained::into_super(view.webview()),
    }
}

pub(crate) fn run(view: &WebView, source: &str, told: Told<String>) {
    let world =
        |main| unsafe { WKContentWorld::worldWithName(&NSString::from_str("genyxo"), main) };
    call(view, source, world, told);
}

pub(crate) fn read(view: &WebView, source: &str, told: Told<String>) {
    let source = format!("return {source}");
    call(
        view,
        &source,
        |main| unsafe { WKContentWorld::pageWorld(main) },
        told,
    );
}

pub(crate) fn mute(_: &WebView, _: bool) -> bool {
    false
}

pub(crate) fn sounds(_: &WebView) -> bool {
    true
}

pub(crate) fn house(view: &WebView, window: &WebviewWindow) -> bool {
    window
        .ns_window()
        .is_ok_and(|window| view.reparent(window.cast()).is_ok())
}

pub(crate) fn permits(_: &WebView, told: Box<dyn FnOnce(Vec<Value>)>) {
    told(Vec::new());
}

pub(crate) fn permit(_: &WebView, _: &str, _: &str, _: Option<bool>, told: Told<()>) {
    told(None);
}

pub(crate) fn guard(_: &WebView, _: Reach) -> Result<(), ()> {
    Ok(())
}

fn call(
    view: &WebView,
    source: &str,
    world: impl FnOnce(MainThreadMarker) -> Retained<WKContentWorld>,
    told: Told<String>,
) {
    let Some(main) = MainThreadMarker::new() else {
        return told(None);
    };
    let told = Cell::new(Some(told));
    let done = RcBlock::new(move |value: *mut AnyObject, _: *mut NSError| {
        let text = unsafe { value.as_ref() }
            .and_then(|value| value.downcast_ref::<NSString>())
            .map(ToString::to_string);
        if let Some(told) = told.take() {
            told(text);
        }
    });
    unsafe {
        let world = world(main);
        view.webview()
            .callAsyncJavaScript_arguments_inFrame_inContentWorld_completionHandler(
                &NSString::from_str(source),
                None,
                None,
                &world,
                Some(&done),
            );
    }
}

fn jpeg(image: &NSImage) -> Option<Vec<u8>> {
    let raw = image.TIFFRepresentation()?;
    let bits = NSBitmapImageRep::initWithData(NSBitmapImageRep::alloc(), &raw)?;
    let data = unsafe {
        bits.representationUsingType_properties(NSBitmapImageFileType::JPEG, &NSDictionary::new())
    }?;
    Some(data.to_vec())
}

pub(crate) fn picture(view: &WebView, scale: Option<f64>, told: Told<Vec<u8>>) {
    let Some(main) = MainThreadMarker::new() else {
        return told(None);
    };
    let told = Cell::new(Some(told));
    let done = RcBlock::new(move |image: *mut NSImage, _: *mut NSError| {
        if let Some(told) = told.take() {
            told(unsafe { image.as_ref() }.and_then(jpeg));
        }
    });
    let view = view.webview();
    unsafe {
        let choice = WKSnapshotConfiguration::new(main);
        if let Some(scale) = scale {
            let width = (view.frame().size.width * scale).max(1.0);
            choice.setSnapshotWidth(Some(&NSNumber::new_f64(width)));
        }
        view.takeSnapshotWithConfiguration_completionHandler(Some(&choice), &done);
    }
}

pub(crate) fn strike(_: &WebView, _: &Stroke, told: Told<()>) {
    told(None);
}

pub(crate) const TRUSTED: bool = false;

pub(crate) fn watch(_: &WebView, _: Rc<dyn Fn(Change)>) -> Result<(), ()> {
    Ok(())
}

pub(crate) fn seen(view: &WebView) -> Seen {
    let view = view.webview();
    unsafe {
        Seen {
            back: view.canGoBack(),
            forward: view.canGoForward(),
        }
    }
}

pub(crate) fn back(view: &WebView) {
    let _ = unsafe { view.webview().goBack() };
}
pub(crate) fn forward(view: &WebView) {
    let _ = unsafe { view.webview().goForward() };
}
pub(crate) fn halt(view: &WebView) {
    unsafe { view.webview().stopLoading() };
}

fn store(view: &WebView) -> Retained<WKWebsiteDataStore> {
    unsafe { view.webview().configuration().websiteDataStore() }
}

pub(crate) fn forget(view: &WebView, origin: Option<&str>, told: Told<()>) {
    let Some(origin) = origin else {
        return told(view.clear_all_browsing_data().ok());
    };
    let (Some(host), Some(main)) = (
        Url::parse(origin)
            .ok()
            .and_then(|url| url.host_str().map(str::to_owned)),
        MainThreadMarker::new(),
    ) else {
        return told(None);
    };
    let kinds = unsafe { WKWebsiteDataStore::allWebsiteDataTypes(main) };
    let data = store(view);
    let told = Cell::new(Some(told));
    let next = (data.clone(), kinds.clone());
    let found = RcBlock::new(move |records: NonNull<NSArray<WKWebsiteDataRecord>>| {
        let mine = NSMutableArray::<WKWebsiteDataRecord>::new();
        for record in unsafe { records.as_ref() } {
            let name = unsafe { record.displayName() }.to_string();
            if host == name || host.ends_with(&format!(".{name}")) {
                mine.addObject(&record);
            }
        }
        let told = Cell::new(told.take());
        let gone = RcBlock::new(move || {
            if let Some(told) = told.take() {
                told(Some(()));
            }
        });
        unsafe {
            next.0
                .removeDataOfTypes_forDataRecords_completionHandler(&next.1, &mine, &gone);
        }
    });
    unsafe { data.fetchDataRecordsOfTypes_completionHandler(&kinds, &found) };
}
