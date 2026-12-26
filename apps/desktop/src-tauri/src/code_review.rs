use crate::code_workspace::{
    CHECKOUT_LIMIT, CodeState, Input, MAX_READ, Project, Reply, allowed, blocking, branch_name,
    checkout, console_text, git, git_input, launch, repository_site, resolve_file, secret, status,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    env, fs,
    path::{Path, PathBuf},
    process::Command,
    time::Duration,
};
use tauri::{State, WebviewWindow};

const MAX_LISTED: usize = 500;
const MAX_TITLE: usize = 250;
const MAX_BODY: usize = 20_000;
const MAX_LINK: usize = 6_000;
const PUSH_LIMIT: Duration = Duration::from_secs(300);
const SITE_LIMIT: Duration = Duration::from_secs(60);

#[derive(Serialize)]
pub(crate) struct Lines {
    path: String,
    status: String,
    added: Option<u32>,
    removed: Option<u32>,
}

#[derive(Serialize)]
pub(crate) struct Review {
    git: bool,
    branch: Option<String>,
    base: Option<String>,
    site: Option<String>,
    added: u32,
    removed: u32,
    files: Vec<Lines>,
    commits: Vec<String>,
}

#[derive(Serialize, Deserialize, Debug, PartialEq)]
#[serde(rename_all(serialize = "camelCase", deserialize = "camelCase"))]
pub(crate) struct Pull {
    number: u64,
    title: String,
    url: String,
    state: String,
    #[serde(default)]
    is_draft: bool,
}

#[derive(Serialize)]
pub(crate) struct Opened {
    url: String,
    created: bool,
}

#[derive(Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Way {
    Open,
    Draft,
    Manual,
}

#[derive(Deserialize)]
pub(crate) struct Request {
    branch: String,
    title: String,
    body: String,
    commit: bool,
    way: Way,
}

fn base(project: &Project) -> Option<String> {
    git(
        project,
        &["symbolic-ref", "--short", "refs/remotes/origin/HEAD"],
        4_096,
    )
    .ok()
    .and_then(|name| name.trim().strip_prefix("origin/").map(str::to_owned))
    .or_else(|| {
        ["main", "master"]
            .into_iter()
            .find(|name| {
                git(
                    project,
                    &[
                        "rev-parse",
                        "--verify",
                        "--quiet",
                        &format!("refs/remotes/origin/{name}"),
                    ],
                    4_096,
                )
                .is_ok()
            })
            .map(str::to_owned)
    })
}

fn site(project: &Project) -> Option<String> {
    git(project, &["config", "--get", "remote.origin.url"], 4_096)
        .ok()
        .and_then(|address| repository_site(address.trim()))
}

fn counted(raw: &str) -> HashMap<String, (Option<u32>, Option<u32>)> {
    let mut rows = raw.split('\0');
    let mut found = HashMap::new();
    while let Some(row) = rows.next() {
        let mut parts = row.splitn(3, '\t');
        let (Some(added), Some(removed), Some(path)) = (parts.next(), parts.next(), parts.next())
        else {
            continue;
        };
        let path = if path.is_empty() {
            rows.next();
            rows.next().unwrap_or_default()
        } else {
            path
        };
        found.insert(path.to_owned(), (added.parse().ok(), removed.parse().ok()));
    }
    found
}

fn new_lines(root: &Path, path: &str) -> Option<u32> {
    let file = resolve_file(root, path).ok()?;
    if fs::metadata(&file).ok()?.len() > MAX_READ {
        return None;
    }
    let raw = fs::read(file).ok()?;
    if raw.contains(&0) {
        return None;
    }
    let ends = raw.iter().filter(|byte| **byte == b'\n').count();
    let tail = raw.last().is_some_and(|byte| *byte != b'\n');
    u32::try_from(ends + usize::from(tail)).ok()
}

fn review(project: &Project) -> Review {
    let state = status(project);
    if !state.git {
        return Review {
            git: false,
            branch: None,
            base: None,
            site: None,
            added: 0,
            removed: 0,
            files: Vec::new(),
            commits: Vec::new(),
        };
    }
    let common = [
        "diff",
        "--numstat",
        "-z",
        "--no-ext-diff",
        "--no-textconv",
        "--relative",
    ];
    let numbers = |tail: &str| {
        let arguments: Vec<&str> = common.iter().copied().chain([tail, "--", "."]).collect();
        git(project, &arguments, 1024 * 1024)
    };
    let known = counted(
        &numbers("HEAD")
            .or_else(|_| numbers("--cached"))
            .unwrap_or_default(),
    );
    let files: Vec<Lines> = state
        .changes
        .into_iter()
        .map(|change| {
            let (added, removed) = match known.get(&change.path) {
                Some(lines) => *lines,
                None if change.status == "??" && project.local() => {
                    (new_lines(&project.root, &change.path), Some(0))
                }
                None => (None, None),
            };
            Lines {
                path: change.path,
                status: change.status,
                added,
                removed,
            }
        })
        .collect();
    let base = base(project);
    let commits = base
        .as_ref()
        .and_then(|base| {
            git(
                project,
                &[
                    "log",
                    "--format=%s",
                    "--max-count=50",
                    &format!("refs/remotes/origin/{base}..HEAD"),
                ],
                64 * 1024,
            )
            .ok()
        })
        .map(|raw| raw.lines().map(str::to_owned).collect())
        .unwrap_or_default();
    Review {
        git: true,
        branch: state.branch,
        base,
        site: site(project),
        added: files.iter().filter_map(|file| file.added).sum(),
        removed: files.iter().filter_map(|file| file.removed).sum(),
        files,
        commits,
    }
}

fn github_tool(project: &Project, arguments: &[&str]) -> Option<Command> {
    if !project.local() {
        return None;
    }
    let installed = env::var_os("ProgramFiles")
        .map(|root| PathBuf::from(root).join("GitHub CLI").join("gh.exe"))
        .filter(|path| path.is_file());
    let mut command = Command::new(installed.unwrap_or_else(|| PathBuf::from("gh.exe")));
    command
        .args(arguments)
        .current_dir(&project.root)
        .env("GH_PROMPT_DISABLED", "1")
        .env("GH_NO_UPDATE_NOTIFIER", "1")
        .env("NO_COLOR", "1");
    Some(command)
}

fn pull(project: &Project) -> Option<Pull> {
    let branch = status(project).branch?;
    if Some(&branch) == base(project).as_ref() || !site(project)?.starts_with("https://github.com/")
    {
        return None;
    }
    let command = github_tool(
        project,
        &["pr", "view", "--json", "number,title,url,state,isDraft"],
    )?;
    let result = launch(command, SITE_LIMIT, 64 * 1024, Input::Closed, false, |_| ()).ok()?;
    (result.exit_code == Some(0))
        .then(|| serde_json::from_slice::<Pull>(&result.output).ok())
        .flatten()
        .filter(|pull| pull.url.starts_with("https://github.com/"))
}

fn encoded(text: &str) -> String {
    text.bytes()
        .map(|byte| {
            if byte.is_ascii_alphanumeric() || b"-._~".contains(&byte) {
                char::from(byte).to_string()
            } else {
                format!("%{byte:02X}")
            }
        })
        .collect()
}

fn page(site: &str, base: &str, request: &Request) -> String {
    let (branch, title) = (encoded(&request.branch), encoded(&request.title));
    let body = encoded(&request.body);
    let with = |address: String, key: &str| {
        let full = format!("{address}&{key}={body}");
        if body.is_empty() || full.len() > MAX_LINK {
            address
        } else {
            full
        }
    };
    if site.starts_with("https://gitlab.com/") {
        with(
            format!(
                "{site}/-/merge_requests/new?merge_request%5Bsource_branch%5D={branch}&merge_request%5Btarget_branch%5D={}&merge_request%5Btitle%5D={title}",
                encoded(base)
            ),
            "merge_request%5Bdescription%5D",
        )
    } else if site.starts_with("https://bitbucket.org/") {
        format!("{site}/pull-requests/new?source={branch}&t=1")
    } else {
        with(
            format!(
                "{site}/compare/{}...{branch}?expand=1&title={title}",
                encoded(base)
            ),
            "body",
        )
    }
}

fn staged(project: &Project) -> Reply<bool> {
    let raw = git(
        project,
        &["diff", "--cached", "--name-only", "-z"],
        1024 * 1024,
    )?;
    if raw
        .split('\0')
        .any(|path| path.rsplit('/').next().is_some_and(secret))
    {
        return Err("secret");
    }
    Ok(!raw.is_empty())
}

fn commit(project: &Project, title: &str) -> Reply<()> {
    let changes = status(project).changes;
    if changes.len() >= MAX_LISTED {
        return Err("many");
    }
    staged(project)?;
    let paths: Vec<u8> = changes
        .iter()
        .filter(|change| !change.status.starts_with(['R', 'C']) || change.status.len() > 1)
        .flat_map(|change| change.path.bytes().chain([0]))
        .collect();
    if !paths.is_empty() {
        let added = git_input(
            project,
            &[
                "--literal-pathspecs",
                "add",
                "-A",
                "--pathspec-from-file=-",
                "--pathspec-file-nul",
            ],
            paths,
        )?;
        if added.exit_code != Some(0) {
            return Err("failed");
        }
    }
    if !staged(project)? {
        return Ok(());
    }
    let result = git_input(
        project,
        &["commit", "--quiet", "--file=-"],
        title.as_bytes().to_vec(),
    )?;
    if result.exit_code == Some(0) {
        Ok(())
    } else {
        Err("commit")
    }
}

fn push_failure(errors: &str) -> &'static str {
    let text = errors.to_ascii_lowercase();
    if [
        "permission denied",
        "authentication failed",
        "could not read username",
        "invalid username",
        "403",
    ]
    .iter()
    .any(|sign| text.contains(sign))
    {
        "push-auth"
    } else if text.contains("[rejected]") || text.contains("non-fast-forward") {
        "push-behind"
    } else {
        "push"
    }
}

fn create(project: &Project, request: &Request) -> Reply<Opened> {
    if request.title.trim().is_empty()
        || request.title.len() > MAX_TITLE
        || request.title.chars().any(char::is_control)
        || request.body.len() > MAX_BODY
    {
        return Err("invalid");
    }
    branch_name(project, &request.branch)?;
    let state = status(project);
    if !state.git {
        return Err("failed");
    }
    let site = site(project).ok_or("no-site")?;
    let base = base(project).ok_or("no-base")?;
    if request.branch == base {
        return Err("base");
    }
    if state.branch.as_deref() != Some(request.branch.as_str()) {
        checkout(project, &["switch", "-c", &request.branch])?;
    }
    if request.commit {
        commit(project, request.title.trim())?;
    }
    let ahead = git(
        project,
        &[
            "rev-list",
            "--count",
            &format!("refs/remotes/origin/{base}..HEAD"),
        ],
        4_096,
    )?;
    if ahead.trim() == "0" {
        return Err("empty");
    }
    let result = crate::code_workspace::git_raw(
        project,
        &[
            "push",
            "--set-upstream",
            "origin",
            &format!("HEAD:refs/heads/{}", request.branch),
        ],
        64 * 1024,
        PUSH_LIMIT,
    )?;
    if result.exit_code != Some(0) {
        return Err(push_failure(&console_text(&result.errors)));
    }
    if request.way != Way::Manual && site.starts_with("https://github.com/") {
        let mut arguments = vec![
            "pr",
            "create",
            "--title",
            request.title.trim(),
            "--body-file",
            "-",
            "--head",
            &request.branch,
            "--base",
            &base,
        ];
        if request.way == Way::Draft {
            arguments.push("--draft");
        }
        let made = github_tool(project, &arguments).and_then(|command| {
            launch(
                command,
                CHECKOUT_LIMIT,
                64 * 1024,
                Input::Bytes(request.body.as_bytes().to_vec()),
                false,
                |_| (),
            )
            .ok()
        });
        let url = made
            .filter(|made| made.exit_code == Some(0))
            .and_then(|made| {
                console_text(&made.output)
                    .lines()
                    .map(str::trim)
                    .rfind(|line| line.starts_with("https://github.com/"))
                    .map(str::to_owned)
            });
        if let Some(url) = url {
            return Ok(Opened { url, created: true });
        }
    }
    Ok(Opened {
        url: page(&site, &base, request),
        created: false,
    })
}

#[tauri::command]
pub(crate) async fn desktop_code_review(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
) -> Reply<Review> {
    allowed(&window)?;
    let project = code.trusted(&project)?;
    blocking(move || Ok(review(&project))).await
}

#[tauri::command]
pub(crate) async fn desktop_code_pull(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
) -> Reply<Option<Pull>> {
    allowed(&window)?;
    let project = code.trusted(&project)?;
    blocking(move || Ok(pull(&project))).await
}

#[tauri::command]
pub(crate) async fn desktop_code_pull_create(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
    request: Request,
) -> Reply<Opened> {
    allowed(&window)?;
    let project = code.trusted(&project)?;
    let opened = blocking(move || create(&project, &request)).await?;
    crate::official_web::open_system_browser(&opened.url).map_err(|_| "failed")?;
    Ok(opened)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::native_windows_auth::random;

    struct Folder(PathBuf);
    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn run(root: &Path, arguments: &[&str]) {
        let done = Command::new("git")
            .args([
                "-c",
                "user.name=Test",
                "-c",
                "user.email=test@example.com",
                "-c",
                "commit.gpgsign=false",
            ])
            .args(arguments)
            .current_dir(root)
            .output()
            .unwrap();
        assert!(
            done.status.success(),
            "{arguments:?}: {}",
            String::from_utf8_lossy(&done.stderr)
        );
    }

    fn repository() -> (Folder, Project) {
        let home = env::temp_dir().join(format!("genyxo-review-{}", random().unwrap()));
        let work = home.join("work");
        fs::create_dir_all(&work).unwrap();
        run(&home, &["init", "-q", "--bare", "remote.git"]);
        run(&work, &["init", "-q", "-b", "main"]);
        for (key, value) in [
            ("user.name", "Test"),
            ("user.email", "test@example.com"),
            ("commit.gpgsign", "false"),
            ("core.autocrlf", "false"),
        ] {
            run(&work, &["config", key, value]);
        }
        fs::write(work.join("app.ts"), "one\ntwo\n").unwrap();
        run(&work, &["add", "."]);
        run(&work, &["commit", "-q", "-m", "start"]);
        run(&work, &["remote", "add", "origin", "../remote.git"]);
        run(&work, &["push", "-q", "origin", "main"]);
        (Folder(home), Project::fixture(work))
    }

    fn request(branch: &str) -> Request {
        Request {
            branch: branch.to_owned(),
            title: "Fix the sum & more".to_owned(),
            body: "Why\n\nBecause".to_owned(),
            commit: true,
            way: Way::Manual,
        }
    }

    #[test]
    fn line_counts_cover_edits_new_files_and_commits() {
        let (_home, project) = repository();
        fs::write(project.root.join("app.ts"), "one\n2\n3\n").unwrap();
        fs::write(project.root.join("новый файл.ts"), "a\nb").unwrap();
        fs::write(project.root.join(".env"), "TOKEN=fixture\n").unwrap();
        let found = review(&project);
        assert_eq!((found.added, found.removed), (4, 1));
        assert_eq!(found.files.len(), 2);
        assert_eq!(found.base.as_deref(), Some("main"));
        assert!(found.commits.is_empty());
    }

    #[test]
    fn a_commit_takes_only_visible_files_and_refuses_secrets() {
        let (_home, project) = repository();
        fs::write(project.root.join("[a].ts"), "new\n").unwrap();
        fs::write(project.root.join(".env"), "TOKEN=fixture\n").unwrap();
        checkout(&project, &["switch", "-c", "feature/sum"]).unwrap();
        commit(&project, "Add a file").unwrap();
        let names = git(&project, &["show", "--name-only", "--format=%s"], 4_096).unwrap();
        assert!(names.contains("Add a file") && names.contains("[a].ts"));
        assert!(!names.contains(".env"));
        run(&project.root, &["add", "-f", ".env"]);
        assert_eq!(commit(&project, "Leak").err(), Some("secret"));
    }

    #[test]
    fn a_pull_request_never_goes_from_the_main_branch() {
        let (_home, project) = repository();
        assert_eq!(
            create(&project, &request("feature/x")).err(),
            Some("no-site")
        );
        run(
            &project.root,
            &[
                "config",
                "remote.origin.url",
                "https://github.com/me/app.git",
            ],
        );
        assert_eq!(create(&project, &request("main")).err(), Some("base"));
        assert_eq!(create(&project, &request("-x")).err(), Some("invalid"));
        assert_eq!(create(&project, &request("feature/x")).err(), Some("empty"));
        assert_eq!(status(&project).branch.as_deref(), Some("feature/x"));
    }

    #[test]
    fn the_site_page_carries_an_escaped_title_and_a_short_body() {
        let mut request = request("feature/sum");
        assert_eq!(
            page("https://github.com/me/app", "main", &request),
            "https://github.com/me/app/compare/main...feature%2Fsum?expand=1&title=Fix%20the%20sum%20%26%20more&body=Why%0A%0ABecause"
        );
        assert!(page("https://gitlab.com/me/app", "main", &request).contains("merge_requests/new"));
        request.body = "a".repeat(MAX_LINK);
        assert!(!page("https://github.com/me/app", "main", &request).contains("body="));
    }

    #[test]
    fn push_problems_are_told_apart() {
        assert_eq!(
            push_failure("git@github.com: Permission denied (publickey)"),
            "push-auth"
        );
        assert_eq!(
            push_failure(" ! [rejected] HEAD -> x (fetch first)"),
            "push-behind"
        );
        assert_eq!(push_failure("pre-push hook declined"), "push");
    }

    #[test]
    fn renamed_files_keep_their_line_counts() {
        let found = counted("1\t2\tsrc/a.ts\x003\t0\t\0old.ts\0new.ts\0-\t-\tlogo.png\0");
        assert_eq!(found["src/a.ts"], (Some(1), Some(2)));
        assert_eq!(found["new.ts"], (Some(3), Some(0)));
        assert_eq!(found["logo.png"], (None, None));
    }
}
