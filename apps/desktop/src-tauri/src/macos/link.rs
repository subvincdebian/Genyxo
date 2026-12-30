use crate::browser_link::{HOST, Reader, Writer, attend};
use std::{
    fs,
    os::unix::fs::{DirBuilderExt, PermissionsExt},
    path::{Path, PathBuf},
    process::Command,
    time::Duration,
};
use tauri::AppHandle;
use tokio::net::{UnixListener, UnixStream};

const BROWSERS: [&str; 3] = ["Google/Chrome", "Microsoft Edge", "Chromium"];
const RETRY: Duration = Duration::from_secs(5);

fn support() -> Option<PathBuf> {
    Some(PathBuf::from(std::env::var_os("HOME")?).join("Library/Application Support"))
}

fn folder() -> Option<PathBuf> {
    Some(support()?.join("com.genyxo.desktop/link"))
}

pub(crate) async fn reach() -> Option<(Reader, Writer)> {
    let stream = UnixStream::connect(folder()?.join("door")).await.ok()?;
    let (reader, writer) = stream.into_split();
    Some((Box::new(reader), Box::new(writer)))
}

async fn doors(app: &AppHandle) -> Option<()> {
    let folder = folder()?;
    if !folder.is_dir() {
        fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(&folder)
            .ok()?;
    }
    fs::set_permissions(&folder, fs::Permissions::from_mode(0o700)).ok()?;
    let door = folder.join("door");
    let _ = fs::remove_file(&door);
    let listener = UnixListener::bind(&door).ok()?;
    loop {
        let (guest, _) = listener.accept().await.ok()?;
        let (reader, writer) = guest.into_split();
        attend(app.clone(), Box::new(reader), Box::new(writer));
    }
}

pub(crate) async fn listen(app: AppHandle) {
    loop {
        let _ = doors(&app).await;
        tokio::time::sleep(RETRY).await;
    }
}

pub(crate) fn launch() {
    let bundle = std::env::current_exe()
        .ok()
        .and_then(|path| Some(path.ancestors().nth(3)?.to_path_buf()));
    if let Some(bundle) = bundle {
        let _ = Command::new("/usr/bin/open").arg(bundle).spawn();
    }
}

fn card_of(browser: &str) -> Option<PathBuf> {
    Some(
        support()?
            .join(browser)
            .join("NativeMessagingHosts")
            .join(format!("{HOST}.json")),
    )
}

pub(crate) fn register(card: &Path) -> Result<(), ()> {
    for browser in BROWSERS {
        let place = card_of(browser).ok_or(())?;
        fs::create_dir_all(place.parent().ok_or(())?).map_err(|_| ())?;
        fs::copy(card, place).map_err(|_| ())?;
    }
    Ok(())
}

pub(crate) fn unregister() {
    for place in BROWSERS.iter().filter_map(|browser| card_of(browser)) {
        let _ = fs::remove_file(place);
    }
}
