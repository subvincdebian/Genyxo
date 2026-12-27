use crate::{
    code_workspace::Reply,
    computer_sound::{Ear, RATE},
};
use std::{
    sync::mpsc::{Sender, channel},
    time::Duration,
};
use windows::Win32::{
    Media::Audio::{
        AUDCLNT_BUFFERFLAGS_SILENT, AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM,
        AUDCLNT_STREAMFLAGS_LOOPBACK, AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY, IAudioCaptureClient,
        IAudioClient, IMMDeviceEnumerator, MMDeviceEnumerator, WAVE_FORMAT_PCM, WAVEFORMATEX,
        eConsole, eRender,
    },
    System::Com::{CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx},
};

const SECOND: i64 = 10_000_000;
const PAUSE: Duration = Duration::from_millis(40);
const AGAIN: Duration = Duration::from_secs(1);
const PATIENCE: Duration = Duration::from_secs(5);

fn open() -> windows::core::Result<(IAudioClient, IAudioCaptureClient)> {
    let format = WAVEFORMATEX {
        wFormatTag: WAVE_FORMAT_PCM as u16,
        nChannels: 1,
        nSamplesPerSec: RATE,
        nAvgBytesPerSec: RATE * 2,
        nBlockAlign: 2,
        wBitsPerSample: 16,
        cbSize: 0,
    };
    unsafe {
        let devices: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let client: IAudioClient = devices
            .GetDefaultAudioEndpoint(eRender, eConsole)?
            .Activate(CLSCTX_ALL, None)?;
        client.Initialize(
            AUDCLNT_SHAREMODE_SHARED,
            AUDCLNT_STREAMFLAGS_LOOPBACK
                | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM
                | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY,
            SECOND,
            0,
            &raw const format,
            None,
        )?;
        let source = client.GetService()?;
        client.Start()?;
        Ok((client, source))
    }
}

fn drain(source: &IAudioCaptureClient, ear: &Ear) -> windows::core::Result<()> {
    unsafe {
        while source.GetNextPacketSize()? > 0 {
            let (mut data, mut count, mut flags) = (std::ptr::null_mut(), 0, 0);
            source.GetBuffer(&raw mut data, &raw mut count, &raw mut flags, None, None)?;
            let count = count as usize;
            if data.is_null() || flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0 {
                ear.hear(std::iter::repeat_n(0, count));
            } else {
                let raw = std::slice::from_raw_parts(data, count * 2);
                ear.hear(raw.as_chunks().0.iter().copied().map(i16::from_le_bytes));
            }
            source.ReleaseBuffer(count as u32)?;
        }
    }
    Ok(())
}

fn listen(ear: &Ear, opened: &Sender<bool>) {
    let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
    while ear.listening() {
        let ready = open();
        let _ = opened.send(ready.is_ok());
        if let Ok((client, source)) = ready {
            while ear.listening() && drain(&source, ear).is_ok() {
                std::thread::sleep(PAUSE);
            }
            let _ = unsafe { client.Stop() };
        }
        if ear.listening() {
            std::thread::sleep(AGAIN);
        }
    }
}

pub(crate) fn capture(ear: Ear) -> Reply<()> {
    let (send, opened) = channel();
    std::thread::Builder::new()
        .name("genyxo-sound".into())
        .spawn(move || listen(&ear, &send))
        .map_err(|_| "failed")?;
    match opened.recv_timeout(PATIENCE) {
        Ok(true) => Ok(()),
        _ => Err("no-sound"),
    }
}
