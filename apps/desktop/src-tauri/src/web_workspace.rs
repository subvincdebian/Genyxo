//! Full Web workspace through the user's browser. No external page runs in Tauri.
use serde::{Deserialize, Serialize};
use tauri::WebviewWindow;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum WebWorkspaceDestination {
    #[default]
    Chat,
    Scheduled,
    Library,
    Plugins,
    Agents,
    Account,
}

impl WebWorkspaceDestination {
    const fn url(self) -> &'static str {
        match self {
            Self::Chat => "https://genyxo.com/chat",
            Self::Scheduled => "https://genyxo.com/scheduled",
            Self::Library => "https://genyxo.com/library",
            Self::Plugins => "https://genyxo.com/plugins",
            Self::Agents => "https://genyxo.com/agents",
            Self::Account => "https://genyxo.com/profile",
        }
    }
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum LaunchMode {
    #[cfg(windows)]
    AppWindow,
    Browser,
}

#[tauri::command]
pub(crate) fn desktop_open_web_workspace(
    window: WebviewWindow,
    destination: Option<WebWorkspaceDestination>,
) -> Result<LaunchMode, &'static str> {
    if !crate::packaged_main_window(&window) {
        return Err("Browser unavailable");
    }
    let destination = destination.unwrap_or_default();
    // A successful process handoff says nothing about sign-in or a visible window.
    #[cfg(windows)]
    if windows_launcher::open_default_chromium_app(destination) {
        return Ok(LaunchMode::AppWindow);
    }
    crate::official_web::open_system_browser(destination.url())?;
    Ok(LaunchMode::Browser)
}

#[cfg(windows)]
mod windows_launcher {
    use super::WebWorkspaceDestination;
    use std::{
        ffi::OsString,
        fs,
        os::windows::ffi::{OsStrExt, OsStringExt},
        path::{Path, PathBuf},
        process::Command,
        slice,
    };
    use windows::{
        Win32::{
            Foundation::{HLOCAL, LocalFree},
            System::Com::CoTaskMemFree,
            UI::Shell::{
                ASSOCF_IS_PROTOCOL, ASSOCF_NOFIXUPS, ASSOCF_NOTRUNCATE, ASSOCSTR, ASSOCSTR_COMMAND,
                ASSOCSTR_EXECUTABLE, AssocQueryStringW, CommandLineToArgvW, FOLDERID_ProgramFiles,
                FOLDERID_ProgramFilesX86, KNOWN_FOLDER_FLAG, SHGetKnownFolderPath,
            },
        },
        core::{GUID, PCWSTR, PWSTR, w},
    };

    const EDGE: &str = r"Microsoft\Edge\Application\msedge.exe";
    const CHROME: &str = r"Google\Chrome\Application\chrome.exe";
    const MAX_ASSOC: u32 = 32_768;

    fn association(field: ASSOCSTR) -> Option<OsString> {
        let mut size = MAX_ASSOC;
        let mut out = vec![0u16; size as usize];
        // Read the actual current-user HTTPS association; never rewrite a default.
        let status = unsafe {
            AssocQueryStringW(
                ASSOCF_IS_PROTOCOL | ASSOCF_NOFIXUPS | ASSOCF_NOTRUNCATE,
                field,
                w!("https"),
                w!("open"),
                Some(PWSTR(out.as_mut_ptr())),
                &mut size,
            )
        };
        if status.0 != 0 || size == 0 || size > MAX_ASSOC {
            return None;
        }
        let n = out.iter().position(|c| *c == 0)?;
        if n == 0 {
            return None;
        }
        Some(OsString::from_wide(&out[..n]))
    }

    fn default_arguments_are_standard(args: &[OsString]) -> bool {
        let placeholder = |arg: &OsString| matches!(arg.to_str(), Some("%1" | "%L" | "%l"));
        match args {
            [link] => placeholder(link),
            [mode, link] => {
                matches!(mode.to_str(), Some("--single-argument" | "--")) && placeholder(link)
            }
            _ => false,
        }
    }

    fn association_arguments(template: &OsString) -> Option<Vec<OsString>> {
        let input: Vec<u16> = template.encode_wide().chain([0]).collect();
        let mut argc = 0;
        // Parse association metadata only; no part of its command line is executed.
        let argv = unsafe { CommandLineToArgvW(PCWSTR(input.as_ptr()), &mut argc) };
        if argv.is_null() {
            return None;
        }
        let result = if (2..=3).contains(&argc) {
            unsafe { slice::from_raw_parts(argv, argc as usize) }
                .iter()
                .map(|arg| {
                    if arg.is_null() {
                        None
                    } else {
                        Some(OsString::from_wide(unsafe { arg.as_wide() }))
                    }
                })
                .collect()
        } else {
            None
        };
        let _ = unsafe { LocalFree(Some(HLOCAL(argv.cast()))) };
        result
    }

    fn known_folder(id: &GUID) -> Option<PathBuf> {
        // Do not use a caller-selected directory or mutable process PATH.
        let raw = unsafe { SHGetKnownFolderPath(id, KNOWN_FOLDER_FLAG(0), None) }.ok()?;
        if raw.is_null() {
            return None;
        }
        let directory = PathBuf::from(OsString::from_wide(unsafe { raw.as_wide() }));
        unsafe { CoTaskMemFree(Some(raw.0.cast())) };
        fs::canonicalize(directory).ok()
    }

    fn install_matches(registered: &Path, root: &Path, relative: &str) -> bool {
        let Ok(candidate) = fs::canonicalize(root.join(relative)) else {
            return false;
        };
        // Reject aliases out of the protected install location, never use a
        // similarly named browser in a profile, workspace, or via PATH.
        candidate == root.join(relative) && candidate.is_file() && candidate == registered
    }

    fn registered_app_browser() -> Option<PathBuf> {
        let executable = PathBuf::from(association(ASSOCSTR_EXECUTABLE)?);
        if !executable.is_absolute() {
            return None;
        }
        let executable = fs::canonicalize(executable).ok()?;
        let command = association_arguments(&association(ASSOCSTR_COMMAND)?)?;
        let command_exe = PathBuf::from(command.first()?);
        if !default_arguments_are_standard(&command[1..])
            || !command_exe.is_absolute()
            || fs::canonicalize(command_exe).ok().as_deref() != Some(executable.as_path())
        {
            // If an association chooses a specific/custom profile or handler,
            // use normal ShellExecute instead of dropping that configuration.
            return None;
        }

        [FOLDERID_ProgramFiles, FOLDERID_ProgramFilesX86]
            .iter()
            .filter_map(known_folder)
            .any(|root| {
                [EDGE, CHROME]
                    .iter()
                    .any(|relative| install_matches(&executable, &root, relative))
            })
            .then_some(executable)
    }

    fn app_args(destination: WebWorkspaceDestination) -> [String; 1] {
        // One argument for the browser, no profile choice, new installation,
        // debug port or certificate override. Chromium chooses its normal profile.
        [format!("--app={}", destination.url())]
    }

    pub(super) fn open_default_chromium_app(destination: WebWorkspaceDestination) -> bool {
        let Some(path) = registered_app_browser() else {
            return false;
        };
        Command::new(path)
            .args(app_args(destination))
            .spawn()
            .is_ok()
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn handoff_argument_is_exactly_one_fixed_app_url() {
            use WebWorkspaceDestination::*;
            for (destination, path) in [
                (Chat, "chat"),
                (Scheduled, "scheduled"),
                (Library, "library"),
                (Plugins, "plugins"),
                (Agents, "agents"),
                (Account, "profile"),
            ] {
                assert_eq!(
                    app_args(destination),
                    [format!("--app=https://genyxo.com/{path}")]
                );
            }
        }

        #[test]
        fn custom_profiles_and_nonstandard_handlers_fall_back() {
            let known = ["--single-argument", "%1"].map(OsString::from);
            assert!(default_arguments_are_standard(&known));
            assert!(default_arguments_are_standard(&[OsString::from("%L")]));
            for args in [
                vec!["--profile-directory=Profile 1", "%1"],
                vec!["--incognito", "%1"],
                vec!["--user-data-dir=C:\\test", "%1"],
                vec!["--ignore-certificate-errors", "%1"],
                vec!["https://other.invalid"],
                vec!["--", "%1", "extra"],
                vec![],
            ] {
                assert!(!default_arguments_are_standard(
                    &args.into_iter().map(OsString::from).collect::<Vec<_>>(),
                ));
            }
        }

        #[test]
        fn parses_exact_quoted_default_template_without_shelling_out() {
            let typed = OsString::from(
                r#""C:\Program Files\Google\Chrome\Application\chrome.exe" --single-argument "%1""#,
            );
            let args = association_arguments(&typed).unwrap();
            assert_eq!(
                args[0],
                OsString::from(r"C:\Program Files\Google\Chrome\Application\chrome.exe")
            );
            assert!(default_arguments_are_standard(&args[1..]));
        }

        #[test]
        #[ignore = "diagnostic of current OS default browser only; no process or network access"]
        fn windows_default_handler_is_recognized() {
            assert!(
                registered_app_browser().is_some(),
                "standard system Chrome/Edge required"
            );
        }
    }
}

#[cfg(test)]
mod destination_tests {
    use super::WebWorkspaceDestination as Destination;
    use serde::{
        Deserialize,
        de::value::{Error, StrDeserializer},
    };

    #[test]
    fn destination_contract_only_accepts_verified_names_and_defaults_to_chat() {
        assert_eq!(Destination::default(), Destination::Chat);
        for (value, expected) in [
            ("chat", Destination::Chat),
            ("scheduled", Destination::Scheduled),
            ("library", Destination::Library),
            ("plugins", Destination::Plugins),
            ("agents", Destination::Agents),
            ("account", Destination::Account),
        ] {
            assert_eq!(
                Destination::deserialize(StrDeserializer::<Error>::new(value)).unwrap(),
                expected
            );
        }
        for value in [
            "https://genyxo.com/chat",
            "/agents",
            "profile",
            "overview",
            "Library",
            "chat?new=1",
            "agents#x",
            "https://else.invalid/agents",
            "--app=https://else.invalid",
            "--profile-directory=Profile 2",
        ] {
            assert!(Destination::deserialize(StrDeserializer::<Error>::new(value)).is_err());
        }
    }
}
