use crate::code_workspace::{
    Entry, Finished, Input, MAX_ENTRIES, MAX_MATCHES, MAX_OUTPUT, MAX_READ, MAX_WRITE, Match,
    RUN_LIMIT, Raw, Reply, SKIPPED, console_text, digest, launch, secret,
};
use crate::{menu_folder::local_path, os::process::ssh};
use serde::Serialize;
use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
    process::Command,
    sync::RwLock,
    time::Duration,
};

const CALL_LIMIT: Duration = Duration::from_secs(30);
const MAX_CONFIG: u64 = 256 * 1024;
const MAX_HOSTS: usize = 100;
const GUARD: &str = r#"r=$(readlink -f -- "$1") && [ -d "$r" ] || exit 44
p="$r"; [ -z "$2" ] || p="$r/$2"
[ "$(readlink -m -- "$p")" = "$p" ] || exit 45
"#;

static CONFIG: RwLock<Option<PathBuf>> = RwLock::new(None);

#[derive(Serialize, Debug, PartialEq)]
pub(crate) struct Host {
    name: String,
    address: Option<String>,
}

#[derive(Serialize)]
pub(crate) struct Hosts {
    file: Option<String>,
    hosts: Vec<Host>,
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Remote {
    pub(crate) host: String,
    pub(crate) root: String,
}

#[derive(Serialize)]
pub(crate) struct Folders {
    path: String,
    folders: Vec<String>,
}

fn part(value: &str) -> bool {
    value
        .bytes()
        .next()
        .is_some_and(|b| b.is_ascii_alphanumeric() || b == b'_')
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
}

pub(crate) fn valid_host(host: &str) -> bool {
    let (address, port) = host.split_once(':').unwrap_or((host, "22"));
    let (user, name) = address.split_once('@').unwrap_or(("user", address));
    host.len() <= 255 && part(user) && part(name) && port.parse::<u16>().is_ok_and(|port| port > 0)
}

pub(crate) fn valid_root(path: &str) -> bool {
    path.starts_with('/')
        && path.len() > 1
        && path.len() <= 1_024
        && !path.chars().any(char::is_control)
}

pub(crate) fn valid_file(path: &str) -> Reply<()> {
    let plain = !path.is_empty()
        && path.len() <= 1_024
        && !path.chars().any(|c| c.is_control() || c == '\\')
        && path
            .split('/')
            .all(|part| !matches!(part, "" | "." | "..") && !part.eq_ignore_ascii_case(".git"));
    let name = path.rsplit('/').next().unwrap_or_default();
    if plain && !secret(name) {
        Ok(())
    } else {
        Err("denied")
    }
}

fn valid_folder(path: &str) -> Reply<()> {
    if path.is_empty() {
        Ok(())
    } else {
        valid_file(path)
    }
}

pub(crate) fn quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', r"'\''"))
}

fn line(script: &str, arguments: &[&str]) -> String {
    std::iter::once(quote(script))
        .chain(std::iter::once("genyxo".to_owned()))
        .chain(arguments.iter().map(|argument| quote(argument)))
        .fold("sh -c".to_owned(), |line, part| line + " " + &part)
}

pub(crate) fn connect(host: &str, line: &str) -> Reply<Command> {
    if !valid_host(host) {
        return Err("invalid");
    }
    #[cfg(test)]
    if let Some(shell) = std::env::var_os("GENYXO_TEST_SHELL") {
        let mut command = Command::new(shell);
        command.args(["-c", line]);
        return Ok(command);
    }
    let (address, port) = host
        .split_once(':')
        .map_or((host, None), |(address, port)| (address, Some(port)));
    let mut command = Command::new(ssh()?);
    command.args([
        "-T",
        "-o",
        "BatchMode=yes",
        "-o",
        "StrictHostKeyChecking=yes",
        "-o",
        "ConnectTimeout=10",
        "-o",
        "ServerAliveInterval=15",
        "-o",
        "ForwardAgent=no",
        "-o",
        "ForwardX11=no",
        "-o",
        "ClearAllForwardings=yes",
        "-o",
        "PermitLocalCommand=no",
        "-o",
        "LogLevel=ERROR",
    ]);
    if let Some(file) = config() {
        command.arg("-F").arg(file);
    }
    if let Some(port) = port {
        command.args(["-p", port]);
    }
    command.args([address, line]);
    Ok(command)
}

fn failure(result: &Raw) -> &'static str {
    if result.timed_out {
        return "unreachable";
    }
    match result.exit_code {
        Some(44) => "missing",
        Some(45) => "denied",
        Some(46) => "large",
        Some(47) => "changed",
        Some(255) => {
            let errors = String::from_utf8_lossy(&result.errors);
            if errors.contains("Host key verification failed")
                || errors.contains("REMOTE HOST IDENTIFICATION HAS CHANGED")
            {
                "host-key"
            } else if errors.contains("Permission denied") {
                "auth"
            } else {
                "unreachable"
            }
        }
        _ => "failed",
    }
}

fn ask(
    host: &str,
    script: &str,
    arguments: &[&str],
    input: Input,
    capacity: usize,
) -> Reply<Vec<u8>> {
    let command = connect(host, &line(script, arguments))?;
    let result = launch(command, CALL_LIMIT, capacity, input, false, |_| ())?;
    if result.exit_code == Some(0) && !result.timed_out {
        Ok(result.output)
    } else {
        Err(failure(&result))
    }
}

fn config() -> Option<PathBuf> {
    CONFIG.read().ok().and_then(|file| file.clone())
}

pub(crate) fn valid_config(file: &Path) -> bool {
    file.parent().is_some_and(local_path)
        && fs::symlink_metadata(file).is_ok_and(|meta| meta.is_file() && meta.len() <= MAX_CONFIG)
        && fs::read_to_string(file).is_ok_and(|text| !text.contains('\0'))
}

pub(crate) fn use_config(file: Option<PathBuf>) -> Reply<()> {
    *CONFIG.write().map_err(|_| "failed")? = file;
    Ok(())
}

pub(crate) fn known_hosts(home: &Path) -> Hosts {
    let chosen = config();
    let usual = home.join(".ssh").join("config");
    Hosts {
        hosts: hosts(chosen.as_deref().unwrap_or(&usual)),
        file: chosen.map(|file| file.to_string_lossy().into_owned()),
    }
}

fn hosts(file: &Path) -> Vec<Host> {
    if !fs::metadata(file).is_ok_and(|meta| meta.is_file() && meta.len() <= MAX_CONFIG) {
        return Vec::new();
    }
    let mut found: BTreeMap<String, [Option<String>; 3]> = BTreeMap::new();
    let mut current: Vec<String> = Vec::new();
    for row in fs::read_to_string(file).unwrap_or_default().lines() {
        let Some((key, value)) = row.trim().split_once([' ', '\t', '=']) else {
            continue;
        };
        let value = value.trim_matches(|c: char| c.is_whitespace() || c == '=' || c == '"');
        let field = match key.to_ascii_lowercase().as_str() {
            "host" => {
                current = value
                    .split_whitespace()
                    .map(|name| name.trim_matches('"').to_owned())
                    .filter(|name| valid_host(name))
                    .collect();
                for name in &current {
                    found.entry(name.clone()).or_default();
                }
                continue;
            }
            "match" => {
                current.clear();
                continue;
            }
            "hostname" => 0,
            "user" => 1,
            "port" => 2,
            _ => continue,
        };
        for name in &current {
            if let Some(fields) = found.get_mut(name) {
                fields[field].get_or_insert_with(|| value.to_owned());
            }
        }
    }
    found
        .into_iter()
        .take(MAX_HOSTS)
        .map(|(name, [address, user, port])| {
            let full = format!(
                "{}{}{}",
                user.as_ref()
                    .map(|user| format!("{user}@"))
                    .unwrap_or_default(),
                address.as_deref().unwrap_or(&name),
                port.filter(|port| port != "22")
                    .map(|port| format!(":{port}"))
                    .unwrap_or_default()
            );
            Host {
                address: (full != name && valid_host(&full)).then_some(full),
                name,
            }
        })
        .collect()
}

pub(crate) fn folders(host: &str, path: &str) -> Reply<Folders> {
    if !path.is_empty() && path != "/" && !valid_root(path) {
        return Err("invalid");
    }
    let raw = ask(
        host,
        r#"cd -- "${1:-$HOME}" 2>/dev/null || exit 44
pwd -P
find . -maxdepth 1 -mindepth 1 -type d -printf '%f\n' | head -n 2000"#,
        &[path],
        Input::Closed,
        256 * 1024,
    )?;
    let text = String::from_utf8_lossy(&raw);
    let mut rows = text.lines();
    let path = rows.next().ok_or("failed")?.to_owned();
    let mut folders: Vec<String> = rows
        .filter(|name| !SKIPPED.contains(name))
        .map(str::to_owned)
        .collect();
    folders.sort_by_key(|name| (name.starts_with('.'), name.to_lowercase()));
    Ok(Folders { path, folders })
}

impl Folders {
    pub(crate) fn path(&self) -> &str {
        &self.path
    }
}

impl Remote {
    pub(crate) fn home(&self) -> Reply<String> {
        folders(&self.host, "").map(|found| found.path)
    }

    pub(crate) fn git(&self, arguments: &[&str]) -> Reply<Command> {
        let arguments: Vec<String> = arguments.iter().map(|part| quote(part)).collect();
        connect(
            &self.host,
            &line(
                &format!(
                    r#"cd -- "$1" || exit 44
LC_ALL=C GIT_OPTIONAL_LOCKS=0 GIT_TERMINAL_PROMPT=0 exec git -c core.fsmonitor=false -c core.quotepath=false {}"#,
                    arguments.join(" ")
                ),
                &[&self.root],
            ),
        )
    }

    pub(crate) fn list(&self, folder: &str) -> Reply<Vec<Entry>> {
        valid_folder(folder)?;
        let raw = ask(
            &self.host,
            &format!(
                r#"{GUARD}[ -d "$p" ] || exit 44
find "$p" -maxdepth 1 -mindepth 1 \( -type f -o -type d \) -printf '%y%f\n' | head -n "$3""#
            ),
            &[&self.root, folder, &MAX_ENTRIES.to_string()],
            Input::Closed,
            1024 * 1024,
        )?;
        let mut entries: Vec<Entry> = String::from_utf8_lossy(&raw)
            .lines()
            .filter_map(|row| {
                let directory = row.starts_with('d');
                let name = row.get(1..)?.to_owned();
                if name.is_empty()
                    || (directory && SKIPPED.contains(&name.as_str()))
                    || (!directory && secret(&name))
                {
                    return None;
                }
                Some(Entry {
                    path: if folder.is_empty() {
                        name.clone()
                    } else {
                        format!("{folder}/{name}")
                    },
                    name,
                    directory,
                })
            })
            .collect();
        entries.sort_by_key(|entry| (!entry.directory, entry.name.to_lowercase()));
        Ok(entries)
    }

    pub(crate) fn read(&self, path: &str) -> Reply<(String, String)> {
        valid_file(path)?;
        let raw = ask(
            &self.host,
            &format!(
                r#"{GUARD}[ -f "$p" ] || exit 44
[ "$(stat -c %s -- "$p")" -le "$3" ] || exit 46
cat -- "$p""#
            ),
            &[&self.root, path, &MAX_READ.to_string()],
            Input::Closed,
            MAX_READ as usize,
        )?;
        if raw.contains(&0) {
            return Err("binary");
        }
        let digest = digest(&raw);
        String::from_utf8(raw)
            .map(|text| (text, digest))
            .map_err(|_| "binary")
    }

    pub(crate) fn write(&self, path: &str, content: &str, expected: Option<&str>) -> Reply<String> {
        valid_file(path)?;
        if content.len() > MAX_WRITE || content.contains('\0') {
            return Err("large");
        }
        ask(
            &self.host,
            &format!(
                r#"{GUARD}h=; [ ! -e "$p" ] || h=$(sha256sum < "$p" | cut -c1-64)
[ "$h" = "$3" ] || exit 47
mkdir -p -- "$(dirname -- "$p")" || exit 1
t=$(mktemp) || exit 1
trap 'rm -f -- "$t"' EXIT
cat > "$t" && [ "$(wc -c < "$t")" -eq "$4" ] && cat "$t" > "$p""#
            ),
            &[
                &self.root,
                path,
                expected.unwrap_or_default(),
                &content.len().to_string(),
            ],
            Input::Bytes(content.as_bytes().to_vec()),
            4_096,
        )?;
        Ok(digest(content.as_bytes()))
    }

    pub(crate) fn remove(&self, path: &str, expected: &str) -> Reply<()> {
        valid_file(path)?;
        ask(
            &self.host,
            &format!(
                r#"{GUARD}[ -f "$p" ] || exit 44
[ "$(sha256sum < "$p" | cut -c1-64)" = "$3" ] || exit 47
rm -- "$p""#
            ),
            &[&self.root, path, expected],
            Input::Closed,
            4_096,
        )
        .map(|_| ())
    }

    pub(crate) fn files(&self, limit: usize) -> Reply<Vec<String>> {
        let pruned: Vec<String> = SKIPPED
            .iter()
            .map(|name| format!("-name {}", quote(name)))
            .collect();
        let raw = ask(
            &self.host,
            &format!(
                r#"cd -- "$1" || exit 44
find . -type d \( {} \) -prune -o -type f -printf '%P\n' | head -n "$2""#,
                pruned.join(" -o ")
            ),
            &[&self.root, &limit.to_string()],
            Input::Closed,
            2 * 1024 * 1024,
        )?;
        Ok(String::from_utf8_lossy(&raw)
            .lines()
            .filter(|path| valid_file(path).is_ok())
            .map(str::to_owned)
            .collect())
    }

    pub(crate) fn search(&self, query: &str) -> Reply<Vec<Match>> {
        let query = query.trim();
        if query.is_empty() || query.chars().count() > 200 || query.chars().any(char::is_control) {
            return Err("invalid");
        }
        let excluded: Vec<String> = SKIPPED
            .iter()
            .map(|name| format!("--exclude-dir={}", quote(name)))
            .collect();
        let raw = ask(
            &self.host,
            &format!(
                r#"export LC_ALL=C.UTF-8
cd -- "$1" || exit 44
grep -rIinZF -m 20 {} -e "$2" . 2>/dev/null | cut -c1-1200 | head -n 400"#,
                excluded.join(" ")
            ),
            &[&self.root, query],
            Input::Closed,
            1024 * 1024,
        )?;
        let needle = query.to_lowercase();
        let named = self
            .files(5_000)?
            .into_iter()
            .filter(|path| path.to_lowercase().contains(&needle))
            .map(|path| Match {
                path,
                line: 0,
                text: String::new(),
            });
        let text = String::from_utf8_lossy(&raw);
        let inside = text.lines().filter_map(|row| {
            let (path, rest) = row.split_once('\0')?;
            let (line, text) = rest.split_once(':')?;
            let path = path.strip_prefix("./").unwrap_or(path);
            valid_file(path).ok()?;
            Some(Match {
                path: path.to_owned(),
                line: line.parse().ok()?,
                text: text.trim().chars().take(240).collect(),
            })
        });
        Ok(named.chain(inside).take(MAX_MATCHES).collect())
    }

    pub(crate) fn job(&self, command: &str) -> Reply<Command> {
        connect(
            &self.host,
            &line(
                r#"cd -- "$1" || exit 44
exec 3<&0
group=setsid
command -v setsid >/dev/null 2>&1 || group=
$group sh -c "$2" </dev/null &
job=$!
(cat <&3 >/dev/null; kill -TERM -- "-$job" || kill -TERM "$job") >/dev/null 2>&1 &
watch=$!
wait "$job"
code=$?
kill "$watch" 2>/dev/null
exit "$code""#,
                &[&self.root, command],
            ),
        )
    }

    pub(crate) fn run(&self, command: &str, started: impl FnOnce(u32)) -> Reply<Finished> {
        let command = self.job(command)?;
        let result = launch(command, RUN_LIMIT, MAX_OUTPUT, Input::Held, true, started)?;
        Ok(Finished {
            exit_code: result.exit_code,
            output: console_text(&result.output),
            truncated: result.truncated,
            timed_out: result.timed_out,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hosts_and_paths_cannot_smuggle_options_or_leave_the_project() {
        for good in ["dev", "me@build.example.com", "me@10.0.0.4:2222"] {
            assert!(valid_host(good), "{good}");
        }
        for bad in [
            "",
            "-oProxyCommand=calc",
            "me@-oX",
            "a b",
            "a;b",
            "$(x)",
            "me@host:0",
            "me@host:x",
            "a@b@c",
        ] {
            assert!(!valid_host(bad), "{bad}");
        }
        for bad in [
            "",
            "/etc/passwd",
            "../x",
            "a/../b",
            "a//b",
            ".git/config",
            ".env",
            "k/id_rsa",
            "a\\b",
            "a\nb",
        ] {
            assert!(valid_file(bad).is_err(), "{bad}");
        }
        assert!(valid_file("src/it's $(here).ts").is_ok());
        assert_eq!(quote("it's"), r"'it'\''s'");
    }

    #[test]
    fn config_lists_only_plain_hosts() {
        let home = crate::os::files::scratch().join(format!(
            "genyxo-ssh-{}",
            crate::native_windows_auth::random().unwrap()
        ));
        fs::create_dir_all(home.join(".ssh")).unwrap();
        fs::write(
            home.join(".ssh/config"),
            "Host web api\n  HostName 10.0.0.1\n\tUser = me\n  Port 2222\nHost *\n  User other\nhost=box\nHost !no *.lan\n",
        )
        .unwrap();
        let named = |name: &str, address: Option<&str>| Host {
            name: name.to_owned(),
            address: address.map(str::to_owned),
        };
        let file = home.join(".ssh/config");
        assert_eq!(
            hosts(&file),
            [
                named("api", Some("me@10.0.0.1:2222")),
                named("box", None),
                named("web", Some("me@10.0.0.1:2222")),
            ]
        );
        assert!(valid_config(&file));
        assert!(!valid_config(&home));
        assert!(!valid_config(&home.join("missing")));
        fs::remove_dir_all(home).unwrap();
    }

    #[test]
    fn remote_scripts_read_write_search_and_run_in_a_real_shell() {
        let shell = Path::new("C:\\Program Files\\Git\\usr\\bin\\sh.exe");
        if !shell.is_file() {
            return;
        }
        unsafe { std::env::set_var("GENYXO_TEST_SHELL", shell) };
        let folder = crate::os::files::scratch().join(format!(
            "genyxo-remote-{}",
            crate::native_windows_auth::random().unwrap()
        ));
        fs::create_dir_all(folder.join("src")).unwrap();
        fs::write(folder.join("src/a.ts"), "const sum = 1;\n").unwrap();
        fs::write(folder.join(".env"), "TOKEN=fixture").unwrap();
        let root = folders("dev", &unix(&folder)).unwrap().path;
        let remote = Remote {
            host: "dev".into(),
            root,
        };
        let names: Vec<String> = remote
            .list("")
            .unwrap()
            .into_iter()
            .map(|entry| entry.name)
            .collect();
        assert_eq!(names, ["src"]);
        let (text, before) = remote.read("src/a.ts").unwrap();
        assert_eq!(text, "const sum = 1;\n");
        assert_eq!(remote.read("src/none.ts"), Err("missing"));
        assert_eq!(remote.write("src/a.ts", "x", None), Err("changed"));
        let after = remote
            .write("src/a.ts", "it's 'new'\nпривет", Some(&before))
            .unwrap();
        assert_eq!(remote.read("src/a.ts").unwrap().1, after);
        remote.write("deep/b.ts", "y", None).unwrap();
        assert_eq!(remote.search("ПРИВЕТ").unwrap()[0].path, "src/a.ts");
        assert!(remote.search("fixture").unwrap().is_empty());
        assert_eq!(remote.files(10).unwrap().len(), 2);
        let done = remote
            .run("echo \"it's $PWD\" && ls missing; exit 3", |_| ())
            .unwrap();
        assert_eq!(done.exit_code, Some(3));
        assert!(done.output.contains("it's /") && done.output.contains("missing"));
        assert_eq!(remote.remove("deep/b.ts", "0"), Err("changed"));
        assert!(remote.remove("src/a.ts", &after).is_ok());
        fs::remove_dir_all(folder).unwrap();
    }

    fn unix(path: &Path) -> String {
        let text = path.to_string_lossy().replace('\\', "/");
        format!("/{}{}", text[..1].to_lowercase(), &text[2..])
    }
}
