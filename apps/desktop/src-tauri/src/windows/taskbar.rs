use std::sync::Mutex;
use tauri::{WebviewWindow, image::Image};
use windows::{
    Win32::{
        Foundation::PROPERTYKEY,
        System::Com::{
            CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx,
            CoUninitialize, StructuredStorage::PROPVARIANT,
        },
        UI::Shell::{
            Common::{IObjectArray, IObjectCollection},
            DestinationList, EnumerableObjectCollection, ICustomDestinationList, IShellLinkW,
            PropertiesSystem::IPropertyStore,
            SetCurrentProcessExplicitAppUserModelID, ShellLink,
        },
    },
    core::{GUID, HSTRING, Interface},
};

const TITLE: PROPERTYKEY = PROPERTYKEY {
    fmtid: GUID::from_u128(0xf29f85e0_4ff9_1068_ab91_08002b27b3d9),
    pid: 2,
};
const DOT: usize = 32;
const INK: [u8; 3] = [45, 212, 170];
static SHOWN: Mutex<Vec<String>> = Mutex::new(Vec::new());

pub(crate) fn name(id: &str) {
    let _ = unsafe { SetCurrentProcessExplicitAppUserModelID(&HSTRING::from(id)) };
}

fn dot() -> Image<'static> {
    let (middle, reach) = (DOT as f64 / 2.0, DOT as f64 * 0.34);
    let mut rgba = Vec::with_capacity(DOT * DOT * 4);
    for y in 0..DOT {
        for x in 0..DOT {
            let away = (x as f64 + 0.5 - middle).hypot(y as f64 + 0.5 - middle);
            let cover = (reach - away + 0.5).clamp(0.0, 1.0);
            rgba.extend(INK);
            rgba.push((cover * 255.0) as u8);
        }
    }
    Image::new_owned(rgba, DOT as u32, DOT as u32)
}

pub(crate) fn mark(window: &WebviewWindow, unread: bool) {
    let _ = window.set_overlay_icon(unread.then(dot));
}

fn link(path: &HSTRING, flag: &str, title: &str) -> windows::core::Result<IShellLinkW> {
    unsafe {
        let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
        link.SetPath(path)?;
        link.SetArguments(&HSTRING::from(flag))?;
        link.SetIconLocation(path, 0)?;
        let store: IPropertyStore = link.cast()?;
        store.SetValue(&TITLE, &PROPVARIANT::from(title))?;
        store.Commit()?;
        Ok(link)
    }
}

fn publish(list: &[(&'static str, String)]) -> windows::core::Result<()> {
    let path = HSTRING::from(std::env::current_exe().unwrap_or_default().as_path());
    unsafe {
        let jump: ICustomDestinationList =
            CoCreateInstance(&DestinationList, None, CLSCTX_INPROC_SERVER)?;
        let mut room = 0;
        let _removed: IObjectArray = jump.BeginList(&mut room)?;
        let tasks: IObjectCollection =
            CoCreateInstance(&EnumerableObjectCollection, None, CLSCTX_INPROC_SERVER)?;
        for (flag, title) in list {
            tasks.AddObject(&link(&path, flag, title)?)?;
        }
        jump.AddUserTasks(&tasks.cast::<IObjectArray>()?)?;
        jump.CommitList()
    }
}

pub(crate) fn tasks(list: [(&'static str, String); 3]) {
    let titles: Vec<String> = list.iter().map(|(_, title)| title.clone()).collect();
    let Ok(mut shown) = SHOWN.lock() else {
        return;
    };
    if *shown == titles {
        return;
    }
    *shown = titles;
    drop(shown);
    std::thread::spawn(move || {
        if unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }.is_err() {
            return;
        }
        let done = publish(&list);
        unsafe { CoUninitialize() };
        if done.is_err()
            && let Ok(mut shown) = SHOWN.lock()
        {
            shown.clear();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_unread_dot_is_round_and_smooth() {
        let icon = dot();
        let at = |x: usize, y: usize| icon.rgba()[(y * DOT + x) * 4 + 3];
        assert_eq!(at(0, 0), 0);
        assert_eq!(at(16, 16), 255);
        assert_eq!(at(16, 5), at(5, 16));
        assert!((0..DOT).any(|x| (1..255).contains(&at(x, 8))));
    }

    #[test]
    fn a_shortcut_carries_its_title_and_argument() {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let made = link(
                &HSTRING::from("C:\\Windows\\explorer.exe"),
                "--quick",
                "Вопрос",
            )
            .unwrap();
            let store: IPropertyStore = made.cast().unwrap();
            assert_eq!(store.GetValue(&TITLE).unwrap().to_string(), "Вопрос");
            let mut line = [0_u16; 64];
            made.GetArguments(&mut line).unwrap();
            assert!(String::from_utf16_lossy(&line).starts_with("--quick\0"));
        }
    }
}
