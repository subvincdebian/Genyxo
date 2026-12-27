use super::screen::with_content;
use crate::{
    code_workspace::Reply,
    computer_sound::{Ear, RATE},
};
use block2::RcBlock;
use objc2::{
    AnyThread, DefinedClass, Encoding, RefEncode, define_class, msg_send,
    rc::Retained,
    runtime::{AnyObject, NSObject},
};
use objc2_core_graphics::{CGPreflightScreenCaptureAccess, CGRequestScreenCaptureAccess};
use objc2_foundation::{NSArray, NSError};
use objc2_screen_capture_kit::{
    SCContentFilter, SCShareableContent, SCStream, SCStreamConfiguration,
};
use std::{
    ffi::c_void,
    sync::mpsc::{Sender, channel},
    time::Duration,
};

const AUDIO: isize = 1;
const PATIENCE: Duration = Duration::from_secs(5);
const LOOK: Duration = Duration::from_millis(200);

#[repr(C)]
pub(crate) struct Sample {
    _private: [u8; 0],
}

unsafe impl RefEncode for Sample {
    const ENCODING_REF: Encoding =
        Encoding::Pointer(&Encoding::Struct("opaqueCMSampleBuffer", &[]));
}

#[link(name = "CoreMedia", kind = "framework")]
unsafe extern "C" {
    fn CMSampleBufferGetDataBuffer(sample: *const Sample) -> *const c_void;
    fn CMBlockBufferGetDataLength(block: *const c_void) -> usize;
    fn CMBlockBufferCopyDataBytes(
        block: *const c_void,
        offset: usize,
        length: usize,
        target: *mut c_void,
    ) -> i32;
}

fn floats(sample: *const Sample) -> Option<Vec<f32>> {
    unsafe {
        let block = CMSampleBufferGetDataBuffer(sample.as_ref()?);
        if block.is_null() {
            return None;
        }
        let mut sound = vec![0_f32; CMBlockBufferGetDataLength(block) / size_of::<f32>()];
        let length = sound.len() * size_of::<f32>();
        (CMBlockBufferCopyDataBytes(block, 0, length, sound.as_mut_ptr().cast()) == 0)
            .then_some(sound)
    }
}

define_class!(
    #[unsafe(super(NSObject))]
    #[name = "GenyxoSoundOutput"]
    #[ivars = Ear]
    struct Output;

    impl Output {
        #[unsafe(method(stream:didOutputSampleBuffer:ofType:))]
        fn output(&self, _stream: &SCStream, sample: *mut Sample, kind: isize) {
            if kind == AUDIO
                && let Some(sound) = floats(sample)
            {
                self.ivars().hear(
                    sound
                        .into_iter()
                        .map(|value| (value.clamp(-1.0, 1.0) * f32::from(i16::MAX)) as i16),
                );
            }
        }
    }
);

fn output(ear: Ear) -> Retained<Output> {
    let this = Output::alloc().set_ivars(ear);
    unsafe { msg_send![super(this), init] }
}

struct Running(Retained<SCStream>, Retained<Output>);
unsafe impl Send for Running {}

fn begin(content: &SCShareableContent, ear: Ear, send: Sender<Option<Running>>) {
    let screen = unsafe { content.displays() }.to_vec().into_iter().next();
    let Some(screen) = screen else {
        let _ = send.send(None);
        return;
    };
    unsafe {
        let filter = SCContentFilter::initWithDisplay_excludingWindows(
            SCContentFilter::alloc(),
            &screen,
            &NSArray::from_retained_slice(&[]),
        );
        let settings = SCStreamConfiguration::new();
        settings.setWidth(2);
        settings.setHeight(2);
        settings.setCapturesAudio(true);
        settings.setExcludesCurrentProcessAudio(true);
        settings.setSampleRate(RATE as isize);
        settings.setChannelCount(1);
        let stream = SCStream::initWithFilter_configuration_delegate(
            SCStream::alloc(),
            &filter,
            &settings,
            None,
        );
        let output = output(ear);
        let queue: *const AnyObject = std::ptr::null();
        let mut problem: *mut NSError = std::ptr::null_mut();
        let added: bool = msg_send![
            &*stream,
            addStreamOutput: &*output,
            type: AUDIO,
            sampleHandlerQueue: queue,
            error: &raw mut problem
        ];
        if !added {
            let _ = send.send(None);
            return;
        }
        let running = Running(stream.clone(), output);
        let held = std::cell::RefCell::new(Some(running));
        let started = RcBlock::new(move |problem: *mut NSError| {
            let running = held.borrow_mut().take().filter(|_| problem.is_null());
            let _ = send.send(running);
        });
        stream.startCaptureWithCompletionHandler(Some(&started));
    }
}

pub(crate) fn capture(ear: Ear) -> Reply<()> {
    if !CGPreflightScreenCaptureAccess() {
        CGRequestScreenCaptureAccess();
        return Err("screen-access");
    }
    let (send, opened) = channel();
    std::thread::Builder::new()
        .name("genyxo-sound".into())
        .spawn(move || {
            let mine = ear.clone();
            let running =
                with_content(move |content, send| begin(content, ear.clone(), send)).flatten();
            let _ = send.send(running.is_some());
            let Some(Running(stream, _output)) = running else {
                return;
            };
            while mine.listening() {
                std::thread::sleep(LOOK);
            }
            unsafe { stream.stopCaptureWithCompletionHandler(None) };
        })
        .map_err(|_| "failed")?;
    match opened.recv_timeout(PATIENCE * 2) {
        Ok(true) => Ok(()),
        _ => Err("no-sound"),
    }
}
