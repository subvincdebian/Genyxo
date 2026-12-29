use crate::{
    code_workspace::blocking,
    os::{hands, pointer},
    pet_hands::{REFUSED, Reply, card_like, closed_place, prepare, private, within},
    pet_window::pet_page,
};
use serde::Serialize;
use std::{
    sync::{
        Mutex,
        atomic::{AtomicBool, AtomicU32, Ordering},
    },
    time::{Duration, Instant},
};
use tauri::{AppHandle, WebviewWindow};

const TICK: Duration = Duration::from_millis(12);
const GLANCE: Duration = Duration::from_millis(150);
const TWICE: Duration = Duration::from_millis(500);
const LONGEST: Duration = Duration::from_mins(10);
const MAX_NOTES: usize = 40;
pub(crate) const MAX_VALUE: usize = 400;

static TURN: AtomicU32 = AtomicU32::new(0);
static BLIND: AtomicBool = AtomicBool::new(false);
static TAPE: Mutex<Option<Tape>> = Mutex::new(None);

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "what", rename_all = "lowercase")]
pub(crate) enum Note {
    App {
        name: String,
    },
    Click {
        kind: &'static str,
        name: String,
        right: bool,
        double: bool,
    },
    Fill {
        name: String,
        value: String,
        private: bool,
    },
    Press {
        keys: String,
    },
}

#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Mark {
    pub(crate) kind: &'static str,
    pub(crate) name: String,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Field {
    pub(crate) name: String,
    pub(crate) value: String,
    pub(crate) secret: bool,
    pub(crate) long: bool,
}

struct Open {
    before: String,
    now: Field,
}

#[derive(Default)]
struct Tape {
    notes: Vec<Note>,
    app: String,
    open: Option<Open>,
    clicked: Option<Instant>,
}

fn token_like(text: &str) -> bool {
    text.len() >= 24
        && !text.contains(|c: char| c.is_whitespace() || c == '/')
        && text.contains(|c: char| c.is_ascii_digit())
        && text.contains(|c: char| c.is_ascii_alphabetic())
}

impl Tape {
    fn add(&mut self, note: Note) {
        if self.notes.len() < MAX_NOTES {
            self.notes.push(note);
        }
    }

    fn front(&mut self, program: &str) {
        if program.is_empty() || program == self.app {
            return;
        }
        self.close();
        program.clone_into(&mut self.app);
        if matches!(self.notes.last(), Some(Note::App { .. })) {
            self.notes.pop();
        }
        self.add(Note::App {
            name: program.to_owned(),
        });
    }

    fn click(&mut self, mark: Option<Mark>, right: bool, at: Instant) {
        self.close();
        let Some(mark) = mark else { return };
        if !right && matches!(mark.kind, "field" | "document" | "password") {
            return;
        }
        let soon = self
            .clicked
            .replace(at)
            .is_some_and(|last| at.duration_since(last) < TWICE);
        if let Some(Note::Click { name, double, .. }) = self.notes.last_mut()
            && soon
            && !right
            && *name == mark.name
        {
            *double = true;
            return;
        }
        self.add(Note::Click {
            kind: mark.kind,
            name: mark.name,
            right,
            double: false,
        });
    }

    fn look(&mut self, field: Option<Field>) {
        match (&mut self.open, field) {
            (Some(open), Some(field)) if open.now.name == field.name => open.now = field,
            (_, field) => {
                self.close();
                self.open = field.map(|now| Open {
                    before: now.value.clone(),
                    now,
                });
            }
        }
    }

    fn press(&mut self, keys: &str, field: Option<Field>) {
        let long = field.as_ref().is_some_and(|field| field.long);
        if keys == "Enter" {
            if long {
                return;
            }
            if let (Some(open), Some(field)) = (&mut self.open, field)
                && open.now.name == field.name
                && field.value.chars().count() >= open.now.value.chars().count()
            {
                open.now = field;
            }
            self.close();
        }
        self.add(Note::Press { keys: keys.into() });
    }

    fn close(&mut self) {
        let Some(Open { before, now }) = self.open.take() else {
            return;
        };
        if now.secret || private(&now.name) {
            self.add(Note::Fill {
                name: now.name,
                value: String::new(),
                private: true,
            });
            return;
        }
        if now.value == before || now.value.is_empty() {
            return;
        }
        let hidden = card_like(&now.value) || token_like(&now.value);
        let value = if hidden || now.long && !before.is_empty() {
            now.value
                .strip_prefix(before.as_str())
                .filter(|_| !hidden)
                .map(|added| added.trim().to_owned())
                .unwrap_or_default()
        } else {
            now.value
        };
        self.add(Note::Fill {
            name: now.name,
            value,
            private: hidden,
        });
    }
}

fn with(change: impl FnOnce(&mut Tape)) {
    if let Ok(mut tape) = TAPE.lock()
        && let Some(tape) = tape.as_mut()
    {
        change(tape);
    }
}

fn listen(turn: u32) {
    let began = Instant::now();
    let mut glanced: Option<Instant> = None;
    let (mut down, mut held) = (pointer::pressed(), hands::keys_down());
    while TURN.load(Ordering::Acquire) == turn && began.elapsed() < LONGEST {
        std::thread::sleep(TICK);
        let pressed = pointer::pressed();
        if pressed && !down {
            let right = pointer::right();
            if let Some(at) = pointer::here() {
                let place = hands::place_at(at);
                if !closed_place(&place) && within(&place.program) {
                    let mark = hands::mark_at(at);
                    with(|tape| {
                        tape.front(&place.program);
                        tape.click(mark, right, Instant::now());
                    });
                }
            }
        }
        down = pressed;
        let keys = hands::keys_down();
        let fresh = keys.clone().filter(|_| keys != held);
        held = keys;
        if fresh.is_none() && glanced.is_some_and(|last| last.elapsed() < GLANCE) {
            continue;
        }
        glanced = Some(Instant::now());
        let place = hands::front_place();
        let blind = !place.own && (closed_place(&place) || !within(&place.program));
        BLIND.store(blind, Ordering::Release);
        if blind || place.own {
            with(Tape::close);
            continue;
        }
        let field = hands::field();
        with(|tape| {
            tape.front(&place.program);
            match fresh {
                Some(keys) => tape.press(&keys, field),
                None => tape.look(field),
            }
        });
    }
}

#[derive(Serialize)]
pub(crate) struct Record {
    notes: Vec<Note>,
    blind: bool,
    full: bool,
}

fn stop() -> Vec<Note> {
    TURN.fetch_add(1, Ordering::AcqRel);
    BLIND.store(false, Ordering::Release);
    TAPE.lock()
        .ok()
        .and_then(|mut tape| tape.take())
        .map(|mut tape| {
            tape.close();
            tape.notes
        })
        .unwrap_or_default()
}

#[tauri::command]
pub(crate) async fn desktop_record_begin(app: AppHandle, window: WebviewWindow) -> Reply<()> {
    if !pet_page(&window) {
        return Err(REFUSED);
    }
    prepare(app)?;
    stop();
    *TAPE.lock().map_err(|_| REFUSED)? = Some(Tape::default());
    let turn = TURN.load(Ordering::Acquire);
    std::thread::Builder::new()
        .name("genyxo-record".into())
        .spawn(move || listen(turn))
        .map(|_| ())
        .map_err(|_| REFUSED)
}

#[tauri::command]
pub(crate) fn desktop_record_notes(window: WebviewWindow) -> Reply<Record> {
    if !pet_page(&window) {
        return Err(REFUSED);
    }
    let tape = TAPE.lock().map_err(|_| REFUSED)?;
    let notes = tape
        .as_ref()
        .map(|tape| tape.notes.clone())
        .ok_or("stopped")?;
    Ok(Record {
        blind: BLIND.load(Ordering::Acquire),
        full: notes.len() >= MAX_NOTES,
        notes,
    })
}

#[tauri::command]
pub(crate) async fn desktop_record_end(window: WebviewWindow) -> Reply<Vec<Note>> {
    if !pet_page(&window) {
        return Err(REFUSED);
    }
    blocking(|| Ok(stop())).await
}

#[cfg(test)]
pub(crate) fn recorded(work: impl FnOnce()) -> Vec<Note> {
    stop();
    *TAPE.lock().unwrap() = Some(Tape::default());
    let turn = TURN.load(Ordering::Acquire);
    let ear = std::thread::spawn(move || listen(turn));
    work();
    let notes = stop();
    ear.join().unwrap();
    notes
}

#[cfg(test)]
mod tests {
    use super::*;

    fn field(name: &str, value: &str) -> Option<Field> {
        Some(Field {
            name: name.into(),
            value: value.into(),
            ..Default::default()
        })
    }
    fn button(name: &str) -> Option<Mark> {
        Some(Mark {
            kind: "button",
            name: name.into(),
        })
    }
    fn fill(name: &str, value: &str, private: bool) -> Note {
        Note::Fill {
            name: name.into(),
            value: value.into(),
            private,
        }
    }

    #[test]
    fn steps_keep_their_meaning() {
        let mut tape = Tape::default();
        let start = Instant::now();
        tape.front("chrome.exe");
        tape.front("excel.exe");
        tape.click(
            Some(Mark {
                kind: "field",
                name: "City".into(),
            }),
            false,
            start,
        );
        tape.look(field("City", ""));
        tape.look(field("City", "Ky"));
        tape.look(field("City", "Kyiv"));
        tape.press("Enter", field("City", ""));
        tape.look(field("City", "Kyiv"));
        tape.click(button("Report"), false, start);
        tape.click(button("Report"), false, start + Duration::from_millis(200));
        tape.click(button("Save"), true, start + Duration::from_secs(3));
        tape.close();
        assert_eq!(
            tape.notes,
            [
                Note::App {
                    name: "excel.exe".into()
                },
                fill("City", "Kyiv", false),
                Note::Press {
                    keys: "Enter".into()
                },
                Note::Click {
                    kind: "button",
                    name: "Report".into(),
                    right: false,
                    double: true
                },
                Note::Click {
                    kind: "button",
                    name: "Save".into(),
                    right: true,
                    double: false
                },
            ]
        );
    }

    #[test]
    fn secrets_are_never_kept() {
        let mut tape = Tape::default();
        tape.look(Some(Field {
            name: "Login".into(),
            value: "hunter2".into(),
            secret: true,
            long: false,
        }));
        tape.look(field("CVV", ""));
        tape.look(field("CVV", "123"));
        tape.look(field("Note", ""));
        tape.look(field("Note", "4242 4242 4242 4242"));
        tape.look(field("Key", ""));
        tape.look(field("Key", "ab12cd34ef56ab12cd34ef56"));
        tape.close();
        assert_eq!(
            tape.notes,
            [
                fill("Login", "", true),
                fill("CVV", "", true),
                fill("Note", "", true),
                fill("Key", "", true),
            ]
        );
    }

    #[test]
    fn only_the_added_text_of_a_document_is_kept() {
        let mut tape = Tape::default();
        let page = |value: &str| Field {
            name: "Report".into(),
            value: value.into(),
            secret: false,
            long: true,
        };
        tape.look(Some(page("Old text.")));
        tape.look(Some(page("Old text. New line")));
        tape.press("Enter", Some(page("Old text. New line")));
        tape.close();
        assert_eq!(tape.notes, [fill("Report", "New line", false)]);
    }
}
