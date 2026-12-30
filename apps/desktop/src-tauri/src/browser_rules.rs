use crate::pet_hands::{card_like, private, seeker, weighty, words};
use serde::Deserialize;
use std::{
    net::{IpAddr, Ipv4Addr},
    path::{Component, Path, PathBuf},
};
use tauri::Url;

pub(crate) const MAX_TEXT: usize = 8_000;
const MAX_CARRIED: usize = 160;
const LABEL_WORDS: usize = 6;

#[derive(Debug, PartialEq)]
pub(crate) enum Verdict {
    Go,
    Ask(String),
    Person(&'static str),
    No(&'static str),
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(crate) struct Facts {
    pub(crate) found: bool,
    pub(crate) x: f64,
    pub(crate) y: f64,
    pub(crate) kind: String,
    pub(crate) name: String,
    pub(crate) hint: String,
    pub(crate) href: String,
    pub(crate) covered: String,
    pub(crate) secret: bool,
    pub(crate) editable: bool,
    pub(crate) lines: bool,
    pub(crate) seeks: bool,
    pub(crate) disabled: bool,
}

const VAULTS: [&str; 13] = [
    "1password",
    "bitwarden",
    "lastpass",
    "dashlane",
    "keepersecurity",
    "nordpass",
    "roboform",
    "passwarden",
    "keeweb",
    "enpass",
    "passbolt",
    "zohovault",
    "padloc",
];
const MONEY: [&str; 42] = [
    "privat24",
    "privatbank",
    "monobank",
    "oschadbank",
    "raiffeisen",
    "pumb",
    "sberbank",
    "tinkoff",
    "tbank",
    "alfabank",
    "vtb",
    "paypal",
    "wise",
    "revolut",
    "chase",
    "wellsfargo",
    "citi",
    "citibank",
    "barclays",
    "hsbc",
    "santander",
    "n26",
    "ing",
    "commerzbank",
    "sparkasse",
    "bnpparibas",
    "unicredit",
    "bbva",
    "caixabank",
    "capitalone",
    "americanexpress",
    "schwab",
    "fidelity",
    "robinhood",
    "binance",
    "coinbase",
    "kraken",
    "bybit",
    "okx",
    "metamask",
    "payoneer",
    "skrill",
];
const PROGRAMS: [&str; 24] = [
    "exe", "msi", "msix", "appx", "bat", "cmd", "com", "scr", "ps1", "vbs", "js", "jse", "wsf",
    "reg", "lnk", "jar", "hta", "cpl", "dmg", "pkg", "app", "sh", "command", "iso",
];

pub(crate) fn web_address(raw: &str) -> Option<Url> {
    if raw.len() > 4_096 || raw.chars().any(char::is_control) {
        return None;
    }
    let url = Url::parse(raw).ok()?;
    (matches!(url.scheme(), "http" | "https")
        && url.host_str().is_some()
        && url.username().is_empty()
        && url.password().is_none())
    .then_some(url)
}

pub(crate) fn private_host(url: &Url) -> bool {
    let Some(host) = url.host_str() else {
        return false;
    };
    match host.trim_matches(['[', ']']).parse() {
        Err(_) => {
            let name = host.trim_end_matches('.').to_ascii_lowercase();
            name == "localhost" || name.ends_with(".localhost") || name.ends_with(".local")
        }
        Ok(IpAddr::V4(ip)) => near(ip),
        Ok(IpAddr::V6(ip)) => {
            ip.is_loopback()
                || ip.is_unspecified()
                || ip.is_unique_local()
                || ip.is_unicast_link_local()
                || ip.to_ipv4_mapped().is_some_and(near)
        }
    }
}
fn near(ip: Ipv4Addr) -> bool {
    ip.is_private() || ip.is_loopback() || ip.is_link_local() || ip.is_unspecified()
}

pub(crate) fn may_reach(page: &str, target: &str, trusted: &[String]) -> bool {
    let Ok(target) = Url::parse(target) else {
        return true;
    };
    if !private_host(&target) {
        return true;
    }
    Url::parse(page).is_ok_and(|page| {
        page.scheme() == "file"
            || private_host(&page)
            || page
                .host_str()
                .is_some_and(|host| trusted.iter().any(|item| item == host))
    })
}

pub(crate) fn page_file(path: &Path) -> bool {
    path.extension()
        .and_then(|end| end.to_str())
        .is_some_and(|end| {
            ["html", "htm", "xhtml", "svg", "pdf", "txt"]
                .iter()
                .any(|known| end.eq_ignore_ascii_case(known))
        })
}
pub(crate) fn may_open(raw: &str, folders: &[PathBuf]) -> bool {
    Url::parse(raw)
        .ok()
        .filter(|url| url.scheme() == "file" && url.host().is_none())
        .and_then(|url| url.to_file_path().ok())
        .is_some_and(|path| {
            page_file(&path)
                && !path.components().any(|part| part == Component::ParentDir)
                && folders.iter().any(|folder| path.starts_with(folder))
        })
}

pub(crate) fn may_load(raw: &str) -> bool {
    raw == "about:blank"
        || raw == "about:srcdoc"
        || raw.starts_with("blob:http")
        || Url::parse(raw).is_ok_and(|url| matches!(url.scheme(), "http" | "https" | "data"))
}

pub(crate) fn closed_site(url: &Url) -> bool {
    let Some(host) = url.host_str() else {
        return true;
    };
    let host = host.to_ascii_lowercase();
    if host == "pass.proton.me" {
        return true;
    }
    let mut parts = host.split('.').rev().skip(1).filter(|part| *part != "www");
    parts.any(|part| {
        VAULTS.contains(&part)
            || MONEY.contains(&part)
            || part
                .split('-')
                .any(|word| matches!(word, "bank" | "banking" | "banks" | "ibank" | "ebanking"))
            || (part.len() > 6 && (part.ends_with("bank") || part.starts_with("bank")))
    })
}

pub(crate) fn program(name: &str) -> bool {
    name.rsplit('.')
        .next()
        .is_some_and(|end| PROGRAMS.contains(&end.to_ascii_lowercase().as_str()))
}

fn short(name: &str) -> bool {
    words(name).len() <= LABEL_WORDS
}

fn acts_by_address(href: &str) -> bool {
    Url::parse(href).is_ok_and(|url| {
        words(&format!("{} {}", url.path(), url.query().unwrap_or("")))
            .iter()
            .any(|word| {
                matches!(
                    word.as_str(),
                    "delete"
                        | "remove"
                        | "unsubscribe"
                        | "logout"
                        | "signout"
                        | "confirm"
                        | "approve"
                        | "cancel"
                        | "pay"
                        | "checkout"
                        | "purchase"
                        | "revoke"
                        | "deactivate"
                )
            })
    })
}

pub(crate) fn clicking(facts: &Facts, risk: bool, note: &str) -> Verdict {
    if facts.kind == "file" {
        return Verdict::Person("file");
    }
    let shown = || {
        [facts.name.as_str(), note]
            .into_iter()
            .find(|text| !text.trim().is_empty())
            .unwrap_or("?")
            .to_owned()
    };
    if risk {
        return Verdict::Ask(shown());
    }
    if facts.kind == "link" && facts.href.starts_with("http") {
        return if acts_by_address(&facts.href) {
            Verdict::Ask(shown())
        } else {
            Verdict::Go
        };
    }
    if facts.editable
        || matches!(
            facts.kind.as_str(),
            "tab" | "option" | "combobox" | "radio" | "slider" | "summary"
        )
    {
        return Verdict::Go;
    }
    if (short(&facts.name) && weighty(&facts.name))
        || (facts.name.trim().is_empty() && weighty(&facts.hint))
    {
        return Verdict::Ask(shown());
    }
    Verdict::Go
}

pub(crate) fn typing(facts: &Facts, text: &str) -> Verdict {
    if text.len() > MAX_TEXT {
        return Verdict::No("the text is too long");
    }
    if facts.secret || private(&facts.name) || private(&facts.hint) || card_like(text) {
        return Verdict::Person("private");
    }
    if !facts.editable {
        return Verdict::No("this element is not a text field");
    }
    Verdict::Go
}

pub(crate) fn pressing(key: &str, facts: &Facts, risk: bool, note: &str) -> Verdict {
    if facts.secret {
        return Verdict::Person("private");
    }
    let enter = key == "Enter";
    if !enter && key != " " {
        return if risk {
            Verdict::Ask(note.to_owned())
        } else {
            Verdict::Go
        };
    }
    if !facts.editable {
        return clicking(facts, risk, note);
    }
    if !enter || (!risk && (facts.seeks || seeker(&facts.name))) {
        return Verdict::Go;
    }
    Verdict::Ask(
        [note, "Enter"]
            .into_iter()
            .find(|text| !text.is_empty())
            .unwrap_or("Enter")
            .to_owned(),
    )
}

pub(crate) fn visiting(url: &Url, known: &[String]) -> Verdict {
    if closed_site(url) {
        return Verdict::Person("closed");
    }
    let host = url.host_str().unwrap_or_default();
    let carried = url.query().map_or(0, str::len) + url.fragment().map_or(0, str::len);
    let long = url
        .path_segments()
        .is_some_and(|mut parts| parts.any(|part| part.len() > MAX_CARRIED));
    if !known.iter().any(|seen| seen == host) && (carried > MAX_CARRIED || long) {
        return Verdict::Ask(url.as_str().chars().take(400).collect());
    }
    if acts_by_address(url.as_str()) {
        return Verdict::Ask(url.as_str().chars().take(400).collect());
    }
    Verdict::Go
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_local_network_is_closed_to_other_sites() {
        let trusted = ["router.example".to_owned()];
        let reach = |page: &str, target: &str| may_reach(page, target, &trusted);
        for target in [
            "http://localhost:3000/a",
            "http://127.0.0.1/",
            "http://192.168.1.1/",
            "http://10.0.0.8/",
            "http://printer.local/",
            "http://[::1]:80/",
            "http://[::ffff:192.168.1.1]/",
            "http://0.0.0.0/",
        ] {
            assert!(!reach("https://a.com/", target), "{target}");
            assert!(reach("https://router.example/", target), "{target}");
            assert!(reach("http://localhost:5173/", target), "{target}");
        }
        for target in [
            "https://localhost.a.com/",
            "https://10.example.com/",
            "http://8.8.8.8/",
        ] {
            assert!(reach("https://a.com/", target), "{target}");
        }
    }

    #[cfg(windows)]
    #[test]
    fn only_pages_beside_the_chosen_file_open() {
        let folders = [PathBuf::from(r"C:\work\site")];
        assert!(may_open("file:///C:/work/site/index.html", &folders));
        assert!(may_open("file:///C:/work/site/a/b.htm?x#y", &folders));
        for bad in [
            "file:///C:/work/secret.html",
            "file:///C:/work/site/../secret.html",
            "file:///C:/work/site/.env",
            "file://server/work/site/index.html",
            "https://a.com/index.html",
        ] {
            assert!(!may_open(bad, &folders), "{bad}");
        }
        assert!(!may_open("file:///C:/work/site/index.html", &[]));
    }

    fn at(kind: &str, name: &str) -> Facts {
        Facts {
            found: true,
            kind: kind.into(),
            name: name.into(),
            ..Facts::default()
        }
    }
    fn url(raw: &str) -> Url {
        Url::parse(raw).unwrap()
    }

    #[test]
    fn only_web_addresses_open() {
        for raw in ["https://genyxo.com/a?b=c", "http://localhost:3000"] {
            assert!(web_address(raw).is_some(), "{raw}");
        }
        for raw in [
            "file:///C:/a",
            "javascript:alert(1)",
            "https://user:pass@site.com",
            "edge://settings",
            "about:blank",
        ] {
            assert!(web_address(raw).is_none(), "{raw}");
        }
        assert!(may_load("about:blank") && may_load("blob:https://a.com/1"));
        assert!(!may_load("file:///C:/a") && !may_load("tauri://localhost"));
    }

    #[test]
    fn banks_and_vaults_are_left_to_the_person() {
        for raw in [
            "https://www.privat24.ua/",
            "https://online.monobank.ua",
            "https://vault.bitwarden.com",
            "https://my.some-bank.com",
            "https://www.paypal.com/signin",
            "https://deutschebank.de",
        ] {
            assert!(closed_site(&url(raw)), "{raw}");
        }
        for raw in [
            "https://github.com",
            "https://bank.gov.ua.example.com.evil",
            "https://www.booking.com",
            "https://news.ycombinator.com",
            "http://localhost:3000",
        ] {
            assert_eq!(closed_site(&url(raw)), raw.contains("bank"), "{raw}");
        }
    }

    #[test]
    fn weighty_buttons_wait_for_a_yes_and_links_open() {
        for name in ["Send", "Оплатить заказ", "Delete repository", "Видалити"]
        {
            assert!(
                matches!(clicking(&at("button", name), false, ""), Verdict::Ask(_)),
                "{name}"
            );
        }
        for name in ["Next", "Меню", "Показать ещё", "Close"] {
            assert_eq!(clicking(&at("button", name), false, ""), Verdict::Go);
        }
        let mut link = at("link", "Order history");
        link.href = "https://shop.com/orders".into();
        assert_eq!(clicking(&link, false, ""), Verdict::Go);
        link.href = "https://shop.com/account/delete".into();
        assert!(matches!(clicking(&link, false, ""), Verdict::Ask(_)));
        let mut bare = at("button", "");
        bare.hint = "btn-delete icon".into();
        assert_eq!(
            clicking(&bare, false, "Удаляю файл"),
            Verdict::Ask("Удаляю файл".into())
        );
        assert!(matches!(
            clicking(&at("button", "Next"), true, ""),
            Verdict::Ask(_)
        ));
        assert_eq!(
            clicking(&at("file", "Upload"), false, ""),
            Verdict::Person("file")
        );
    }

    #[test]
    fn secrets_and_cards_are_typed_by_the_person() {
        let mut field = at("textbox", "Email");
        field.editable = true;
        assert_eq!(typing(&field, "a@b.com"), Verdict::Go);
        assert_eq!(
            typing(&field, "4242 4242 4242 4242"),
            Verdict::Person("private")
        );
        field.secret = true;
        assert_eq!(typing(&field, "x"), Verdict::Person("private"));
        let mut code = at("textbox", "Код подтверждения");
        code.editable = true;
        assert_eq!(typing(&code, "123456"), Verdict::Person("private"));
        assert!(matches!(typing(&at("button", "Go"), "x"), Verdict::No(_)));
    }

    #[test]
    fn enter_sends_only_after_a_yes() {
        let mut field = at("textbox", "Message");
        field.editable = true;
        assert!(matches!(
            pressing("Enter", &field, false, ""),
            Verdict::Ask(_)
        ));
        field.seeks = true;
        assert_eq!(pressing("Enter", &field, false, ""), Verdict::Go);
        assert_eq!(pressing("ArrowDown", &field, false, ""), Verdict::Go);
    }

    #[test]
    fn new_addresses_cannot_carry_much_away() {
        let long = format!("https://new.site/?q={}", "a".repeat(200));
        assert!(matches!(visiting(&url(&long), &[]), Verdict::Ask(_)));
        assert_eq!(visiting(&url(&long), &["new.site".into()]), Verdict::Go);
        assert_eq!(visiting(&url("https://new.site/a"), &[]), Verdict::Go);
        assert_eq!(
            visiting(&url("https://paypal.com"), &[]),
            Verdict::Person("closed")
        );
    }

    #[test]
    fn programs_are_recognised() {
        assert!(program("setup.EXE") && program("a.dmg"));
        assert!(!program("report.pdf") && !program("table.xlsx"));
    }
}
