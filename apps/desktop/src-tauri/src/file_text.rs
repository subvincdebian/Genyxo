use crate::code_workspace::{Input, launch};
use std::{
    fs::File,
    io::{Read, Write},
    path::Path,
    process::Command,
    time::Duration,
};
use zip::ZipArchive;

const CHILD: &str = "--genyxo-read-pdf";
const PATIENCE: Duration = Duration::from_secs(20);
const MAX_PLAIN: u64 = 5_000_000;
const MAX_PACKED: u64 = 40_000_000;
const MAX_PART: u64 = 24_000_000;
const MAX_PARTS: usize = 400;
const MAX_TEXT: usize = 2_000_000;
const PAGE: char = '\u{c}';
const PLAIN: [&str; 8] = ["txt", "md", "markdown", "csv", "tsv", "log", "html", "htm"];
const PACKED: [&str; 4] = ["docx", "pptx", "xlsx", "odt"];

pub(crate) fn extension(name: &str) -> String {
    Path::new(name)
        .extension()
        .map(|kind| kind.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default()
}

pub(crate) fn readable(name: &str) -> bool {
    let kind = extension(name);
    kind == "pdf" || PLAIN.contains(&kind.as_str()) || PACKED.contains(&kind.as_str())
}

fn cyrillic(byte: u8) -> char {
    match byte {
        0..=0x7f => char::from(byte),
        0xc0..=0xff => char::from_u32(0x0410 + u32::from(byte - 0xc0)).unwrap_or(' '),
        0xa8 => 'Ё',
        0xb8 => 'ё',
        0xb2 => 'І',
        0xb3 => 'і',
        0xaf => 'Ї',
        0xbf => 'ї',
        0xaa => 'Є',
        0xba => 'є',
        0xa5 => 'Ґ',
        0xb4 => 'ґ',
        0xab => '«',
        0xbb => '»',
        0x96 | 0x97 => '–',
        0xb9 => '№',
        _ => ' ',
    }
}

fn decode(raw: &[u8]) -> Option<String> {
    let wide = |rest: &[u8], unit: fn([u8; 2]) -> u16| {
        let units: Vec<u16> = rest.as_chunks::<2>().0.iter().copied().map(unit).collect();
        String::from_utf16_lossy(&units)
    };
    match raw {
        [0xff, 0xfe, rest @ ..] => return Some(wide(rest, u16::from_le_bytes)),
        [0xfe, 0xff, rest @ ..] => return Some(wide(rest, u16::from_be_bytes)),
        _ => {}
    }
    let raw = raw.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(raw);
    if raw.contains(&0) {
        return None;
    }
    Some(match std::str::from_utf8(raw) {
        Ok(text) => text.to_owned(),
        Err(_) => raw.iter().copied().map(cyrillic).collect(),
    })
}

fn entity(name: &str) -> Option<char> {
    Some(match name {
        "amp" => '&',
        "lt" => '<',
        "gt" => '>',
        "quot" => '"',
        "apos" => '\'',
        "nbsp" => ' ',
        _ => {
            let number = name.strip_prefix('#')?;
            let code = match number.strip_prefix(['x', 'X']) {
                Some(hex) => u32::from_str_radix(hex, 16),
                None => number.parse(),
            };
            char::from_u32(code.ok()?)?
        }
    })
}

fn words(source: &str) -> String {
    let mut text = String::new();
    let mut rest = source;
    while let Some(at) = rest.find('&') {
        text.push_str(&rest[..at]);
        rest = &rest[at + 1..];
        let found = rest
            .char_indices()
            .take(10)
            .find(|(_, symbol)| *symbol == ';')
            .and_then(|(end, _)| Some((entity(&rest[..end])?, end)));
        match found {
            Some((symbol, end)) => {
                text.push(symbol);
                rest = &rest[end + 1..];
            }
            None => text.push('&'),
        }
    }
    text + rest
}

fn untagged(source: &str) -> String {
    let mut text = String::new();
    let mut rest = source;
    while let Some(open) = rest.find('<') {
        text.push_str(&words(&rest[..open]));
        rest = &rest[open..];
        if let Some(comment) = rest.strip_prefix("<!--") {
            rest = comment.split_once("-->").map_or("", |(_, after)| after);
            continue;
        }
        let Some(close) = rest.find('>') else {
            return text;
        };
        let tag = &rest[1..close];
        rest = &rest[close + 1..];
        let name = tag
            .trim_start_matches('/')
            .split(|symbol: char| symbol.is_whitespace() || symbol == '/')
            .next()
            .unwrap_or_default()
            .to_ascii_lowercase();
        if !tag.starts_with('/') && !tag.ends_with('/') && matches!(&*name, "script" | "style") {
            let end = format!("</{name}");
            let at = rest
                .as_bytes()
                .windows(end.len())
                .position(|part| part.eq_ignore_ascii_case(end.as_bytes()));
            rest = at.map_or("", |at| &rest[at..]);
            continue;
        }
        match &*name {
            "w:p" | "a:p" | "text:p" | "text:h" | "si" | "w:br" | "br" | "p" | "div" | "li"
            | "tr" | "h1" | "h2" | "h3" | "h4" | "title"
                if tag.starts_with('/') || name.ends_with("br") =>
            {
                text.push('\n');
            }
            "w:tab" | "text:tab" | "text:s" | "td" | "th" | "w:tc" => text.push(' '),
            _ => {}
        }
        if text.len() > MAX_TEXT {
            return text;
        }
    }
    text + &words(rest)
}

fn wanted(kind: &str, part: &str) -> bool {
    match kind {
        "docx" => {
            part == "word/document.xml"
                || ["word/footnotes", "word/header", "word/footer"]
                    .iter()
                    .any(|start| part.starts_with(start))
        }
        "pptx" => part.starts_with("ppt/slides/slide") || part.starts_with("ppt/notesSlides/notes"),
        "xlsx" => part == "xl/sharedStrings.xml",
        _ => part == "content.xml",
    }
}

fn packed(path: &Path, kind: &str) -> Option<String> {
    let mut archive = ZipArchive::new(File::open(path).ok()?).ok()?;
    let mut parts: Vec<String> = archive
        .file_names()
        .filter_map(|part| Some(part.ok()?.into_owned()))
        .filter(|part| part.ends_with(".xml") && wanted(kind, part))
        .collect();
    parts.sort_by_key(|part| (part.len(), part.clone()));
    parts.truncate(MAX_PARTS);
    let mut text = String::new();
    for part in parts {
        let mut raw = Vec::new();
        archive
            .by_name(&part)
            .ok()?
            .take(MAX_PART)
            .read_to_end(&mut raw)
            .ok()?;
        text.push_str(&untagged(&String::from_utf8_lossy(&raw)));
        text.push('\n');
        if text.len() > MAX_TEXT {
            break;
        }
    }
    Some(text)
}

fn pages(path: &Path) -> Option<String> {
    let raw = std::fs::read(path).ok()?;
    let pages = std::panic::catch_unwind(|| pdf_extract::extract_text_from_mem_by_pages(&raw));
    Some(pages.ok()?.ok()?.join(&PAGE.to_string()))
}

fn apart(path: &Path) -> Option<String> {
    let mut command = Command::new(std::env::current_exe().ok()?);
    command.arg(CHILD).arg(path);
    let raw = launch(command, PATIENCE, MAX_TEXT, Input::Closed, false, |_| ()).ok()?;
    (raw.exit_code == Some(0) && !raw.timed_out)
        .then(|| String::from_utf8_lossy(&raw.output).into_owned())
}

pub(crate) fn child() -> bool {
    let mut arguments = std::env::args_os().skip(1);
    if arguments.next().is_none_or(|first| first != CHILD) {
        return false;
    }
    std::panic::set_hook(Box::new(|_| ()));
    let text = arguments.next().and_then(|path| pages(Path::new(&path)));
    let sent = text.is_some_and(|text| std::io::stdout().write_all(text.as_bytes()).is_ok());
    std::process::exit(i32::from(!sent));
}

pub(crate) fn read(path: &Path) -> Option<String> {
    let kind = extension(&path.to_string_lossy());
    let size = path.metadata().ok()?.len();
    let plain = PLAIN.contains(&kind.as_str());
    if size > if plain { MAX_PLAIN } else { MAX_PACKED } {
        return None;
    }
    let text = if plain {
        let text = decode(&std::fs::read(path).ok()?)?;
        if kind.starts_with("htm") {
            untagged(&text)
        } else {
            text
        }
    } else if kind == "pdf" {
        if cfg!(test) {
            pages(path)?
        } else {
            apart(path)?
        }
    } else {
        packed(path, &kind)?
    };
    (!text.trim().is_empty()).then_some(text)
}

pub(crate) fn passages(text: &str, size: usize) -> Vec<(u32, String)> {
    let paged = text.contains(PAGE);
    let mut found = Vec::new();
    for (index, page) in text.split(PAGE).enumerate() {
        let number = if paged { index as u32 + 1 } else { 0 };
        let mut current = String::new();
        let mut length = 0;
        for word in page.split_inclusive(char::is_whitespace) {
            let word = if word.chars().count() > size {
                word.chars().take(size).collect()
            } else {
                word.replace(['\r', '\0'], "")
            };
            let count = word.chars().count();
            let paragraph = length > size / 2 && current.ends_with('\n');
            if length > 0 && (length + count > size || paragraph) {
                found.push((number, std::mem::take(&mut current)));
                length = 0;
            }
            current.push_str(&word);
            length += count;
        }
        found.push((number, current));
    }
    found.retain(|(_, text)| text.chars().any(char::is_alphanumeric));
    for (_, text) in &mut found {
        *text = text.trim().to_owned();
    }
    found
}

#[cfg(test)]
pub(crate) fn sample_pdf(text: &str) -> Vec<u8> {
    let stream = format!("BT /F1 18 Tf 40 100 Td ({text}) Tj ET");
    let objects = [
        "<</Type/Catalog/Pages 2 0 R>>".to_owned(),
        "<</Type/Pages/Kids[3 0 R]/Count 1>>".to_owned(),
        "<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>".to_owned(),
        format!("<</Length {}>>\nstream\n{stream}\nendstream", stream.len()),
        "<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>".to_owned(),
    ];
    let mut raw = "%PDF-1.4\n".to_owned();
    let mut places = Vec::new();
    for (index, object) in objects.iter().enumerate() {
        places.push(raw.len());
        raw.push_str(&format!("{} 0 obj\n{object}\nendobj\n", index + 1));
    }
    let table = raw.len();
    raw.push_str("xref\n0 6\n0000000000 65535 f \n");
    for place in places {
        raw.push_str(&format!("{place:010} 00000 n \n"));
    }
    raw.push_str(&format!(
        "trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n{table}\n%%EOF"
    ));
    raw.into_bytes()
}

#[cfg(test)]
mod tests {
    use super::*;
    use zip::write::SimpleFileOptions;

    #[test]
    fn every_kind_of_document_gives_its_text() {
        let dir = crate::os::files::scratch().join(format!("genyxo-text-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let put = |name: &str, raw: &[u8]| {
            let path = dir.join(name);
            std::fs::write(&path, raw).unwrap();
            read(&path)
        };
        assert_eq!(put("a.txt", "Привіт".as_bytes()).unwrap(), "Привіт");
        assert_eq!(
            put("b.txt", &[0xcf, 0xf0, 0xe8, 0xe2, 0xb3, 0xf2]).unwrap(),
            "Привіт"
        );
        assert_eq!(put("c.txt", &[0xff, 0xfe, 0x1f, 0x04]).unwrap(), "П");
        assert!(put("d.txt", &[1, 0, 2]).is_none());
        let html = put(
            "e.html",
            b"<style>p{}</style><p>Tom &amp; Ann</p><!-- x --><script>if(a<b){}</script>R&D &#1071;",
        );
        assert_eq!(html.unwrap(), "Tom & Ann\nR&D Я");
        assert!(
            put("f.pdf", &sample_pdf("Rent is 500"))
                .unwrap()
                .contains("Rent is 500")
        );
        assert!(put("g.pdf", b"%PDF-1.4 broken").is_none());
        let path = dir.join("h.docx");
        let mut archive = zip::ZipWriter::new(File::create(&path).unwrap());
        archive
            .start_file("word/document.xml", SimpleFileOptions::default())
            .unwrap();
        archive
            .write_all("<w:p><w:t>Договор</w:t></w:p><w:p><w:t>аренды</w:t></w:p>".as_bytes())
            .unwrap();
        archive.finish().unwrap();
        assert_eq!(read(&path).unwrap().trim(), "Договор\nаренды");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn passages_stay_short_and_know_their_page() {
        let long = "слово ".repeat(500);
        let found = passages(&format!("{long}\u{c}Вторая"), 400);
        assert!(found.iter().all(|(_, text)| text.chars().count() <= 400));
        assert_eq!(found.last().unwrap(), &(2, "Вторая".to_owned()));
        assert_eq!(passages("Одна", 400), [(0, "Одна".to_owned())]);
    }
}
