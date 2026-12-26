//! Fixed font catalogue. The page names an entry of this list; it never supplies an address.
use crate::pet_window::companion_window;
use base64::{Engine, engine::general_purpose::STANDARD};
use reqwest::{Client, header};
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, path::PathBuf, sync::OnceLock, time::Duration};
use tauri::{AppHandle, Manager, Url, WebviewWindow};

const FAILED: &str = "font-unavailable";
const HOST: &str = "fonts.gstatic.com";
const AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const SUBSETS: [&str; 4] = ["latin", "latin-ext", "cyrillic", "cyrillic-ext"];
const MAX_SHEET: usize = 256 * 1024;
const MAX_FILE: usize = 1024 * 1024;
const MAX_FACES: usize = 24;
const FONTS: [(&str, &str); 29] = [
    ("inter", "Inter:wght@400;500;600;700"),
    ("geist", "Geist:wght@400;500;600;700"),
    ("roboto", "Roboto:wght@400;500;600;700"),
    ("open-sans", "Open+Sans:wght@400;500;600;700"),
    ("lato", "Lato:wght@400;700"),
    ("montserrat", "Montserrat:wght@400;500;600;700"),
    ("poppins", "Poppins:wght@400;500;600;700"),
    ("nunito", "Nunito:wght@400;500;600;700"),
    ("manrope", "Manrope:wght@400;500;600;700"),
    ("dm-sans", "DM+Sans:wght@400;500;600;700"),
    ("plus-jakarta", "Plus+Jakarta+Sans:wght@400;500;600;700"),
    ("outfit", "Outfit:wght@400;500;600;700"),
    ("figtree", "Figtree:wght@400;500;600;700"),
    ("ibm-plex-sans", "IBM+Plex+Sans:wght@400;500;600;700"),
    ("source-sans", "Source+Sans+3:wght@400;500;600;700"),
    ("work-sans", "Work+Sans:wght@400;500;600;700"),
    ("rubik", "Rubik:wght@400;500;600;700"),
    ("atkinson", "Atkinson+Hyperlegible:wght@400;700"),
    ("lexend", "Lexend:wght@400;500;600;700"),
    ("merriweather", "Merriweather:wght@400;700"),
    ("lora", "Lora:wght@400;500;600;700"),
    ("source-serif", "Source+Serif+4:wght@400;500;600;700"),
    ("literata", "Literata:wght@400;500;600;700"),
    ("playfair", "Playfair+Display:wght@400;500;600;700"),
    ("jetbrains-mono", "JetBrains+Mono:wght@400;500;600;700"),
    ("ibm-plex-mono", "IBM+Plex+Mono:wght@400;500;600;700"),
    ("fira-code", "Fira+Code:wght@400;500;600;700"),
    ("minecraft", "Pixelify+Sans:wght@400;500;600;700"),
    ("elden-ring", "Cinzel:wght@400;500;600;700"),
];

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub(crate) struct Face {
    weight: String,
    range: String,
    data: String,
}

fn client() -> Option<&'static Client> {
    static CLIENT: OnceLock<Option<Client>> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            Client::builder()
                .https_only(true)
                .redirect(reqwest::redirect::Policy::none())
                .connect_timeout(Duration::from_secs(5))
                .timeout(Duration::from_secs(20))
                .build()
                .ok()
        })
        .as_ref()
}

async fn read(url: &str, limit: usize) -> Option<Vec<u8>> {
    let mut response = client()?
        .get(url)
        .header(header::USER_AGENT, AGENT)
        .send()
        .await
        .ok()?
        .error_for_status()
        .ok()?;
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.ok()? {
        if chunk.len() > limit - body.len() {
            return None;
        }
        body.extend_from_slice(&chunk);
    }
    Some(body)
}

fn property<'a>(block: &'a str, name: &str) -> Option<&'a str> {
    block.lines().find_map(|line| {
        line.trim()
            .strip_prefix(name)?
            .strip_prefix(':')?
            .strip_suffix(';')
            .map(str::trim)
    })
}

fn file_url(source: &str) -> Option<&str> {
    let url = source.split_once("url(")?.1.split_once(')')?.0;
    let parsed = Url::parse(url).ok()?;
    (parsed.scheme() == "https" && parsed.host_str() == Some(HOST) && url.ends_with(".woff2"))
        .then_some(url)
}

fn plain(value: &str) -> bool {
    value.len() <= 2_000
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b" ,+-?".contains(&b))
}

fn faces(sheet: &str) -> Vec<(String, String, String)> {
    let mut found: Vec<(String, String, String)> = Vec::new();
    for part in sheet.split("/* ").skip(1) {
        let Some((subset, block)) = part.split_once(" */") else {
            continue;
        };
        if !SUBSETS.contains(&subset) {
            continue;
        }
        let (Some(weight), Some(range), Some(url)) = (
            property(block, "font-weight"),
            property(block, "unicode-range"),
            property(block, "src").and_then(file_url),
        ) else {
            continue;
        };
        if !plain(weight) || !plain(range) {
            continue;
        }
        if let Some(known) = found.iter_mut().find(|face| face.0 == url) {
            let first = known.1.split(' ').next().unwrap_or(weight).to_owned();
            known.1 = format!("{first} {weight}");
        } else if found.len() < MAX_FACES {
            found.push((url.to_owned(), weight.to_owned(), range.to_owned()));
        }
    }
    found
}

async fn download(query: &str) -> Option<Vec<Face>> {
    let sheet = read(
        &format!("https://fonts.googleapis.com/css2?family={query}&display=swap"),
        MAX_SHEET,
    )
    .await?;
    let mut files = Vec::new();
    for (url, weight, range) in faces(std::str::from_utf8(&sheet).ok()?) {
        files.push(tauri::async_runtime::spawn(async move {
            Some(Face {
                weight,
                range,
                data: STANDARD.encode(read(&url, MAX_FILE).await?),
            })
        }));
    }
    let mut ready = Vec::new();
    for file in files {
        ready.push(file.await.ok()??);
    }
    (!ready.is_empty()).then_some(ready)
}

fn kept(app: &AppHandle, id: &str) -> Option<PathBuf> {
    let folder = app.path().app_local_data_dir().ok()?.join("fonts");
    std::fs::create_dir_all(&folder).ok()?;
    Some(folder.join(format!("{id}.json")))
}

#[tauri::command]
pub(crate) async fn desktop_font(
    app: AppHandle,
    window: WebviewWindow,
    id: String,
) -> Result<Vec<Face>, &'static str> {
    if !companion_window(&window) {
        return Err(FAILED);
    }
    let query = HashMap::from(FONTS).remove(id.as_str()).ok_or(FAILED)?;
    let file = kept(&app, &id);
    if let Some(saved) = file
        .as_ref()
        .and_then(|path| std::fs::read(path).ok())
        .and_then(|body| serde_json::from_slice::<Vec<Face>>(&body).ok())
        .filter(|faces| !faces.is_empty())
    {
        return Ok(saved);
    }
    let ready = download(query).await.ok_or(FAILED)?;
    if let Some(path) = file
        && let Ok(body) = serde_json::to_vec(&ready)
    {
        let _ = std::fs::write(path, body);
    }
    Ok(ready)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_known_subsets_from_the_font_host_are_downloaded() {
        let face = |subset: &str, weight: &str, url: &str| {
            format!(
                "/* {subset} */\n@font-face {{\n  font-family: 'Inter';\n  font-weight: {weight};\n  src: url({url}) format('woff2');\n  unicode-range: U+0000-00FF, U+0131;\n}}\n"
            )
        };
        let sheet = [
            face("latin", "400", "https://fonts.gstatic.com/a.woff2"),
            face("latin", "700", "https://fonts.gstatic.com/a.woff2"),
            face("greek", "400", "https://fonts.gstatic.com/b.woff2"),
            face("cyrillic", "400", "https://example.org/c.woff2"),
            face("cyrillic", "400", "https://fonts.gstatic.com/d.ttf"),
        ]
        .concat();
        assert_eq!(
            faces(&sheet),
            [(
                "https://fonts.gstatic.com/a.woff2".to_owned(),
                "400 700".to_owned(),
                "U+0000-00FF, U+0131".to_owned()
            )]
        );
    }
}
