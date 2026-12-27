use crate::{
    code_workspace::{Reply, allowed, blocking},
    os::sound::capture,
};
use std::{
    collections::VecDeque,
    sync::{
        Arc, Condvar, Mutex,
        atomic::{AtomicU32, Ordering},
    },
    time::Duration,
};
use tauri::{State, WebviewWindow, ipc::Response};

pub(crate) const RATE: u32 = 16_000;
const KEPT: usize = RATE as usize * 60;
const ENOUGH: usize = RATE as usize / 10;
const PATIENCE: Duration = Duration::from_millis(400);

#[derive(Default)]
struct Flow {
    samples: Mutex<VecDeque<i16>>,
    fresh: Condvar,
    turn: AtomicU32,
}

#[derive(Clone)]
pub(crate) struct Ear {
    flow: Arc<Flow>,
    turn: u32,
}

#[derive(Default)]
pub(crate) struct Sound(Arc<Flow>);

impl Ear {
    pub(crate) fn listening(&self) -> bool {
        self.flow.turn.load(Ordering::Acquire) == self.turn
    }

    pub(crate) fn hear(&self, sound: impl Iterator<Item = i16>) {
        if !self.listening() {
            return;
        }
        if let Ok(mut samples) = self.flow.samples.lock() {
            samples.extend(sound);
            let extra = samples.len().saturating_sub(KEPT);
            samples.drain(..extra);
            if samples.len() >= ENOUGH {
                self.flow.fresh.notify_one();
            }
        }
    }
}

impl Flow {
    fn begin(self: &Arc<Self>) -> Ear {
        let turn = self.turn.fetch_add(1, Ordering::AcqRel) + 1;
        if let Ok(mut samples) = self.samples.lock() {
            samples.clear();
        }
        Ear {
            flow: self.clone(),
            turn,
        }
    }

    fn take(&self) -> Reply<Vec<u8>> {
        let samples = self.samples.lock().map_err(|_| "failed")?;
        let (mut samples, _) = self
            .fresh
            .wait_timeout_while(samples, PATIENCE, |samples| samples.len() < ENOUGH)
            .map_err(|_| "failed")?;
        Ok(samples.drain(..).flat_map(i16::to_le_bytes).collect())
    }
}

#[tauri::command]
pub(crate) async fn desktop_sound_start(
    window: WebviewWindow,
    sound: State<'_, Sound>,
) -> Reply<()> {
    allowed(&window)?;
    let ear = sound.0.begin();
    blocking(move || capture(ear)).await
}

#[tauri::command]
pub(crate) async fn desktop_sound_read(
    window: WebviewWindow,
    sound: State<'_, Sound>,
) -> Reply<Response> {
    allowed(&window)?;
    let flow = sound.0.clone();
    blocking(move || flow.take()).await.map(Response::new)
}

#[tauri::command]
pub(crate) fn desktop_sound_stop(window: WebviewWindow, sound: State<'_, Sound>) -> Reply<()> {
    allowed(&window)?;
    sound.0.begin();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_new_start_silences_the_old_one_and_memory_stays_bounded() {
        let flow = Arc::new(Flow::default());
        let old = flow.begin();
        old.hear([1; 5].into_iter());
        let new = flow.begin();
        old.hear([2; 5].into_iter());
        assert!(!old.listening());
        new.hear((0..KEPT + 10).map(|index| (index % 100) as i16));
        let raw = flow.take().unwrap();
        assert_eq!(raw.len(), KEPT * 2);
        assert_eq!(&raw[..2], &10_i16.to_le_bytes());
        assert!(flow.take().unwrap().is_empty());
    }

    #[test]
    #[ignore = "needs a computer with a sound output"]
    fn the_sound_of_the_computer_can_be_opened() {
        let flow = Arc::new(Flow::default());
        let ear = flow.begin();
        assert_eq!(capture(ear), Ok(()));
        flow.begin();
    }
}
