import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { getAudioSettings, setAudioSettings, shaped } from "./audio";
import { interactions } from "./interactions";
import { encode } from "./attachments";

const formats = ["audio/webm;codecs=opus", "audio/mp4"];
const format =
  typeof MediaRecorder === "undefined"
    ? undefined
    : formats.find((type) => MediaRecorder.isTypeSupported(type));
export const recordingFormat = format ?? formats[0];
const longest = 120_000;
const audible = 0.01;
const silence = 0.003;

export type Microphone = Readonly<{ id: string; label: string }>;
export type Meter = () => number;
type Session = {
  recorder: MediaRecorder;
  stream: MediaStream;
  context: AudioContext;
  chunks: Blob[];
  loudest: number;
  discard: boolean;
};

const denied = (reason: unknown) =>
  reason instanceof DOMException && reason.name === "NotAllowedError";
const absent = (reason: unknown) =>
  reason instanceof DOMException &&
  ["NotFoundError", "OverconstrainedError"].includes(reason.name);

async function open(id: string): Promise<MediaStream> {
  const quality = {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  };
  if (id)
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: { ...quality, deviceId: { exact: id } },
      });
    } catch (reason) {
      if (!absent(reason)) throw reason;
    }
  return navigator.mediaDevices.getUserMedia({ audio: quality });
}

const chosen = () => {
  const { input } = getAudioSettings();
  return input === "default" ? "" : input;
};
export const openMicrophone = () => open(chosen());
export const startFailure = (reason: unknown) =>
  denied(reason) ? "denied" : absent(reason) ? "no-microphone" : "in-use";

export async function microphones(): Promise<readonly Microphone[]> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter(
      (device) =>
        device.kind === "audioinput" &&
        device.label &&
        device.deviceId !== "communications" &&
        device.deviceId !== "default",
    )
    .map((device) => ({ id: device.deviceId, label: device.label }));
}

export const saveMicrophone = (id: string) => setAudioSettings({ input: id });
export function usesMicrophone(stream: MediaStream | null, item: Microphone) {
  const track = stream?.getAudioTracks()[0];
  const device = track?.getSettings().deviceId;
  return (
    item.id === device ||
    (device === "default" &&
      item.label === track?.label.replace(/^[^-]+ - /, ""))
  );
}

export function useDictation({
  onText,
  onError,
}: {
  onText: (text: string) => void;
  onError: (reason: unknown) => void;
}) {
  const [state, setState] = useState<
    "idle" | "starting" | "recording" | "working"
  >("idle");
  const [quiet, setQuiet] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [devices, setDevices] = useState<readonly Microphone[]>([]);
  const [device, setDevice] = useState("");
  const session = useRef<Session | null>(null);
  const attempt = useRef(0);
  const level = useRef(0);
  const meter = useCallback<Meter>(() => level.current, []);
  const callbacks = useRef({ onText, onError });
  useEffect(() => {
    callbacks.current = { onText, onError };
  });
  useEffect(
    () => () => {
      attempt.current += 1;
      drop();
    },
    [],
  );

  function drop() {
    const current = session.current;
    if (!current) return;
    current.discard = true;
    if (current.recorder.state !== "inactive") current.recorder.stop();
  }

  async function start(id = chosen()) {
    const turn = ++attempt.current;
    const stale = () => attempt.current !== turn;
    setState("starting");
    setQuiet(false);
    setSeconds(0);
    let stream: MediaStream;
    try {
      stream = await open(id);
    } catch (reason) {
      if (stale()) return;
      setState("idle");
      callbacks.current.onError(startFailure(reason));
      return;
    }
    if (stale()) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    context.createMediaStreamSource(stream).connect(analyser);
    await context.resume().catch(() => undefined);
    const recorder = new MediaRecorder(shaped(stream, context), {
      mimeType: recordingFormat,
      audioBitsPerSecond: 32_000,
    });
    const current: Session = {
      recorder,
      stream,
      context,
      chunks: [],
      loudest: context.state === "running" ? 0 : 1,
      discard: stale(),
    };
    session.current = current;
    const samples = new Float32Array(analyser.fftSize);
    const began = performance.now();
    const listen = setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      const peak = samples.reduce(
        (highest, sample) => Math.max(highest, Math.abs(sample)),
        0,
      );
      level.current = Math.min(1, Math.sqrt(peak) * 1.2);
      current.loudest = Math.max(current.loudest, peak);
      const passed = performance.now() - began;
      setSeconds(Math.floor(passed / 1_000));
      setQuiet(passed > 2_500 && current.loudest < audible);
      if (passed > longest) recorder.stop();
    }, 60);
    recorder.ondataavailable = (event) => current.chunks.push(event.data);
    recorder.onstop = () => {
      clearInterval(listen);
      level.current = 0;
      stream.getTracks().forEach((track) => track.stop());
      void context.close().catch(() => undefined);
      if (session.current === current) session.current = null;
      if (!current.discard) void finish(current, turn);
    };
    stream.getAudioTracks()[0]?.addEventListener("ended", () => {
      if (recorder.state !== "inactive") recorder.stop();
    });
    if (current.discard) {
      recorder.onstop(new Event("stop"));
      return;
    }
    recorder.start();
    setDevice(stream.getAudioTracks()[0]?.getSettings().deviceId ?? "");
    setState("recording");
    void microphones().then(
      (found) => {
        if (!stale()) setDevices(found);
      },
      () => undefined,
    );
  }

  async function finish(current: Session, turn: number) {
    const stale = () => attempt.current !== turn;
    if (stale()) return;
    if (current.loudest < silence) {
      setState("idle");
      callbacks.current.onError("silent");
      return;
    }
    setState("working");
    try {
      const audio = await new Blob(current.chunks).arrayBuffer();
      const text = await api.transcribe(
        encode(new Uint8Array(audio)),
        recordingFormat,
        interactions().callLanguage,
      );
      if (stale()) return;
      if (text) callbacks.current.onText(text);
      else callbacks.current.onError("empty");
    } catch (error) {
      if (!stale()) callbacks.current.onError(error);
    } finally {
      if (!stale()) setState("idle");
    }
  }

  return {
    state,
    quiet,
    seconds,
    devices: devices.map((item) => ({
      ...item,
      active:
        item.id === device ||
        usesMicrophone(session.current?.stream ?? null, item),
    })),
    meter,
    available:
      format !== undefined,
    start: () => {
      if (state === "idle") void start();
    },
    finish: () => {
      if (session.current?.recorder.state === "recording")
        session.current.recorder.stop();
    },
    cancel: () => {
      attempt.current += 1;
      drop();
      setState("idle");
    },
    choose: (id: string) => {
      saveMicrophone(id);
      drop();
      void start(id);
    },
  };
}
