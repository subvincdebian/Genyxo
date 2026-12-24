"use client";
export type DictationState = "idle" | "starting" | "listening" | "transcribing";
export type DictationFailure = "unsupported" | "denied" | "no-microphone" | "in-use" | "silent" | "empty" | "signed-out" | "busy" | "failed";
export type Microphone = { id: string; label: string };

const LIMIT_MS = 120_000;
const AUDIBLE = 0.01;
const SILENCE = 0.003;
const MICROPHONE_KEY = "genyxo-microphone";
const quality = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
const named = (reason: unknown, ...names: string[]) => reason instanceof DOMException && names.includes(reason.name);

const toBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

async function openMicrophone(id: string) {
  if (id)
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: { ...quality, deviceId: { exact: id } } });
    } catch (reason) {
      if (!named(reason, "NotFoundError", "OverconstrainedError")) throw reason;
    }
  return navigator.mediaDevices.getUserMedia({ audio: quality });
}

async function transcribe(blob: Blob): Promise<{ text: string } | { failure: DictationFailure }> {
  try {
    const response = await fetch("/api/chat/voice/transcribe", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("authToken") || ""}` },
      body: JSON.stringify({
        audio: await toBase64(blob),
        mimeType: blob.type || "audio/webm",
        locales: [...(navigator.languages || [])].filter((tag) => /^[a-zA-Z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(tag)).slice(0, 4),
      }),
    });
    if (response.status === 401) return { failure: "signed-out" };
    if (response.status === 429) return { failure: "busy" };
    if (!response.ok) return { failure: "failed" };
    const { text } = (await response.json()) as { text?: string };
    return text ? { text } : { failure: "empty" };
  } catch {
    return { failure: "failed" };
  }
}

export function createDictation(events: {
  onState: (state: DictationState) => void;
  onText: (text: string) => void;
  onError: (failure: DictationFailure) => void;
  onProgress?: (progress: { seconds: number; quiet: boolean }) => void;
  onMicrophones?: (devices: Microphone[], active: string) => void;
}) {
  let state: DictationState = "idle";
  let turn = 0;
  let level = 0;
  let recorder: MediaRecorder | null = null;
  const set = (next: DictationState) => {
    state = next;
    events.onState(next);
  };
  const fail = (failure: DictationFailure) => {
    set("idle");
    events.onError(failure);
  };

  async function start(id = localStorage.getItem(MICROPHONE_KEY) || "") {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") return fail("unsupported");
    const own = ++turn;
    set("starting");
    let stream: MediaStream;
    try {
      stream = await openMicrophone(id);
    } catch (reason) {
      if (own === turn) fail(named(reason, "NotAllowedError", "SecurityError") ? "denied" : named(reason, "NotFoundError") ? "no-microphone" : "in-use");
      return;
    }
    const release = () => stream.getTracks().forEach((track) => track.stop());
    if (own !== turn) return release();
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    context.createMediaStreamSource(stream).connect(analyser);
    await context.resume().catch(() => undefined);
    if (own !== turn) {
      release();
      void context.close();
      return;
    }
    const type = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"].find((candidate) => MediaRecorder.isTypeSupported(candidate));
    const current = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 32_000 });
    recorder = current;
    const chunks: Blob[] = [];
    const samples = new Float32Array(analyser.fftSize);
    const began = performance.now();
    let loudest = context.state === "running" ? 0 : 1;
    const listen = setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      const peak = samples.reduce((highest, sample) => Math.max(highest, Math.abs(sample)), 0);
      level = Math.min(1, Math.sqrt(peak) * 1.2);
      loudest = Math.max(loudest, peak);
      const passed = performance.now() - began;
      if (own === turn) events.onProgress?.({ seconds: Math.floor(passed / 1000), quiet: passed > 2500 && loudest < AUDIBLE });
      if (passed > LIMIT_MS && current.state !== "inactive") current.stop();
    }, 60);
    current.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    current.onstop = async () => {
      clearInterval(listen);
      level = 0;
      release();
      void context.close();
      if (own !== turn) return;
      if (loudest < SILENCE) return fail("silent");
      set("transcribing");
      const result = await transcribe(new Blob(chunks, { type: current.mimeType || "audio/webm" }));
      if (own !== turn) return;
      if ("failure" in result) return fail(result.failure);
      set("idle");
      events.onText(result.text);
    };
    stream.getAudioTracks()[0]?.addEventListener("ended", stop);
    current.start(250);
    set("listening");
    const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    if (own !== turn) return;
    const found = devices.filter((device) => device.kind === "audioinput" && device.label && !["default", "communications"].includes(device.deviceId)).map((device) => ({ id: device.deviceId, label: device.label }));
    const track = stream.getAudioTracks()[0];
    const active = track?.getSettings().deviceId || "";
    events.onMicrophones?.(found, found.some((device) => device.id === active) ? active : found.find((device) => track?.label.endsWith(device.label))?.id || "");
  }
  function stop() {
    if (recorder?.state === "recording") recorder.stop();
  }
  function cancel() {
    turn += 1;
    stop();
    if (state !== "idle") set("idle");
  }

  return {
    toggle() {
      if (state === "listening") stop();
      else if (state === "idle") void start();
    },
    choose(id: string) {
      localStorage.setItem(MICROPHONE_KEY, id);
      turn += 1;
      stop();
      void start(id);
    },
    level: () => level,
    stop,
    cancel,
    dispose() {
      turn += 1;
      stop();
    },
  };
}
export type Dictation = ReturnType<typeof createDictation>;
