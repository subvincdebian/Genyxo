import { api } from "./api";
import { encode } from "./attachments";
import { visibleProse } from "./code-agent";
import type { ChatStore } from "./chat-store";
import { readFailure } from "./contracts";
import { decodeSpeech, hear, quiet, takeSpeech, type Hearing } from "./speech";
import { openMicrophone, recordingFormat, startFailure } from "./use-dictation";

export type VoicePhase =
  | "starting"
  | "listening"
  | "hearing"
  | "thinking"
  | "speaking"
  | "waiting";
export type VoiceCallState = Readonly<{
  phase: VoicePhase;
  seconds: number;
  muted: boolean;
  silent: boolean;
  speed: number;
  caption: string;
  mine: boolean;
}>;
export const speeds = [0.75, 1, 1.25, 1.5, 1.75, 2] as const;
export const voices = [
  ["Kore", "Confident and clear", "Уверенный и чёткий"],
  ["Sulafat", "Warm and friendly", "Тёплый и дружелюбный"],
  ["Puck", "Lively and cheerful", "Живой и бодрый"],
  ["Charon", "Calm and informative", "Спокойный и вдумчивый"],
  ["Aoede", "Light and airy", "Лёгкий и воздушный"],
  ["Fenrir", "Energetic and bold", "Энергичный и смелый"],
  ["Leda", "Young and gentle", "Молодой и мягкий"],
  ["Zephyr", "Bright and open", "Яркий и открытый"],
] as const;
export type VoiceName = (typeof voices)[number][0];

const voiceKey = "genyxo.desktop.voice.v1";
const speedKey = "genyxo.desktop.voice-speed.v1";
export const savedVoice = (): VoiceName | null =>
  voices.find(([name]) => name === localStorage.getItem(voiceKey))?.[0] ?? null;
export const saveVoice = (name: VoiceName) =>
  localStorage.setItem(voiceKey, name);

const ROTATE = 10_000;
const LONGEST = 60_000;
const TICK = 50;

type Speech = { text: string; audio: Promise<string | null> | null };
export type VoiceProblem = Readonly<{ kind: "microphone" | "ears" | "voice"; error: unknown }>;

export async function synthesize(text: string, voice: string) {
  const { audio, mimeType } = await api.speak(text, voice);
  const { bytes, type } = decodeSpeech(audio, mimeType);
  return URL.createObjectURL(new Blob([bytes.slice()], { type }));
}

export class VoiceCall {
  private readonly chats: ChatStore;
  private readonly key: string;
  private readonly say: (text: string) => boolean;
  private readonly waiting: () => boolean;
  private readonly ask: string;
  private readonly fail: (problem: VoiceProblem) => void;
  private readonly listeners = new Set<() => void>();
  private readonly offsets = new Map<string, number>();
  private readonly player = new Audio();
  private queue: Speech[] = [];
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private recorder: MediaRecorder | null = null;
  private recorded = 0;
  private hearing: Hearing = quiet;
  private timer: ReturnType<typeof setInterval> | undefined;
  private leave: (() => void) | undefined;
  private listening = 0;
  private url: string | null = null;
  private playing = false;
  private asked = "";
  private began = 0;
  private closed = false;
  private volume = 0;
  private state: VoiceCallState = {
    phase: "starting",
    seconds: 0,
    muted: false,
    silent: false,
    speed: Number(localStorage.getItem(speedKey)) || 1,
    caption: "",
    mine: false,
  };

  constructor(input: {
    chats: ChatStore;
    key: string;
    say: (text: string) => boolean;
    waiting: () => boolean;
    ask: string;
    fail: (problem: VoiceProblem) => void;
  }) {
    this.chats = input.chats;
    this.key = input.key;
    this.say = input.say;
    this.waiting = input.waiting;
    this.ask = input.ask;
    this.fail = input.fail;
    this.player.preservesPitch = true;
    this.player.onended = () => this.finishPart();
    this.player.onerror = () => this.playing && this.finishPart();
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  readonly snapshot = () => this.state;
  readonly meter = () => this.volume;

  async start(): Promise<boolean> {
    for (const message of this.chats.get(this.key)?.messages ?? [])
      this.offsets.set(message.key, message.text.length);
    try {
      const stream = await openMicrophone();
      if (this.closed) {
        stream.getTracks().forEach((track) => track.stop());
        return false;
      }
      this.stream = stream;
    } catch (reason) {
      this.fail({ kind: "microphone", error: startFailure(reason) });
      this.end();
      return false;
    }
    const context = new AudioContext();
    this.context = context;
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    context.createMediaStreamSource(this.stream).connect(analyser);
    const output = context.createAnalyser();
    output.fftSize = 512;
    context.createMediaElementSource(this.player).connect(output);
    output.connect(context.destination);
    await context.resume().catch(() => undefined);
    if (this.closed) return false;
    this.stream.getAudioTracks()[0]?.addEventListener("ended", () => {
      if (this.closed) return;
      this.fail({ kind: "microphone", error: "no-microphone" });
      this.end();
    });
    this.began = performance.now();
    this.leave = this.chats.subscribe(this.follow);
    this.record();
    const samples = new Float32Array(1024);
    const measure = (node: AnalyserNode) => {
      const part = samples.subarray(0, node.fftSize);
      node.getFloatTimeDomainData(part);
      return Math.sqrt(
        part.reduce((sum, value) => sum + value * value, 0) / part.length,
      );
    };
    let last = performance.now();
    this.timer = setInterval(() => {
      const now = performance.now();
      this.tick(measure(analyser), now - last);
      this.volume = Math.min(
        1,
        (this.playing ? measure(output) : this.state.muted ? 0 : measure(analyser)) *
          6,
      );
      last = now;
      const seconds = Math.floor((now - this.began) / 1_000);
      if (seconds !== this.state.seconds) this.set({ seconds });
    }, TICK);
    this.settle();
    return true;
  }

  end() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.timer);
    this.leave?.();
    this.hush();
    if (this.recorder && this.recorder.state !== "inactive") {
      this.recorder.onstop = null;
      this.recorder.stop();
    }
    this.stream?.getTracks().forEach((track) => track.stop());
    void this.context?.close().catch(() => undefined);
    this.emit();
  }
  get over() {
    return this.closed;
  }

  mute(muted: boolean) {
    this.stream?.getAudioTracks().forEach((track) => {
      track.enabled = !muted;
    });
    this.hearing = quiet;
    this.set({ muted });
    this.cut(false);
    this.settle();
  }

  silence(silent: boolean) {
    this.set({ silent });
    if (silent) this.hush();
    this.settle();
  }

  pace(speed: number) {
    localStorage.setItem(speedKey, String(speed));
    this.player.playbackRate = speed;
    this.set({ speed });
  }

  interrupt() {
    for (const message of this.chats.get(this.key)?.messages ?? [])
      this.offsets.set(message.key, Number.MAX_SAFE_INTEGER);
    this.hush();
    this.settle();
  }

  private tick(level: number, elapsed: number) {
    if (this.state.muted) return;
    const before = this.hearing.speaking;
    this.hearing = hear(this.hearing, level, elapsed, this.playing);
    const age = performance.now() - this.recorded;
    if (!before && this.hearing.speaking) {
      if (this.playing || this.queue.length) this.interrupt();
      this.settle();
    } else if (before && (!this.hearing.speaking || age > LONGEST)) {
      this.cut(true);
      this.settle();
    } else if (!this.hearing.speaking && this.hearing.loud === 0 && age > ROTATE)
      this.cut(false);
  }

  private record() {
    if (!this.stream || this.closed) return;
    const chunks: Blob[] = [];
    const recorder = new MediaRecorder(this.stream, {
      mimeType: recordingFormat,
      audioBitsPerSecond: 32_000,
    });
    recorder.ondataavailable = (event) => chunks.push(event.data);
    recorder.onstop = () => {
      const keep = recorder === this.recorder ? false : this.kept.has(recorder);
      this.kept.delete(recorder);
      if (keep) void this.understand(new Blob(chunks));
    };
    this.recorder = recorder;
    this.recorded = performance.now();
    recorder.start();
  }
  private readonly kept = new Set<MediaRecorder>();

  private cut(keep: boolean) {
    const old = this.recorder;
    if (!old || this.closed) return;
    if (keep) this.kept.add(old);
    this.record();
    if (old.state !== "inactive") old.stop();
  }

  private async understand(audio: Blob) {
    this.listening += 1;
    this.settle();
    try {
      const bytes = new Uint8Array(await audio.arrayBuffer());
      const heard = await api.transcribe(encode(bytes), recordingFormat);
      if (this.closed || !heard) return;
      this.set({ caption: heard, mine: true });
      if (this.chats.get(this.key)?.active) {
        void this.chats.stop(this.key);
        await this.idle();
      }
      if (!this.closed) this.say(heard);
    } catch (error) {
      if (!this.closed) this.fail({ kind: "ears", error });
    } finally {
      this.listening -= 1;
      this.settle();
    }
  }

  private idle() {
    return new Promise<void>((resolve) => {
      const check = () => {
        if (this.chats.get(this.key)?.active && !this.closed) return;
        clearTimeout(timer);
        leave();
        resolve();
      };
      const leave = this.chats.subscribe(check);
      const timer = setTimeout(() => {
        leave();
        resolve();
      }, 8_000);
      check();
    });
  }

  private readonly follow = () => {
    if (this.closed) return;
    const chat = this.chats.get(this.key);
    for (const message of chat?.messages.slice(-3) ?? []) {
      if (message.role !== "assistant") continue;
      const from = this.offsets.get(message.key) ?? 0;
      if (message.status === "stopped" || message.status === "failed") {
        this.offsets.set(message.key, Number.MAX_SAFE_INTEGER);
        continue;
      }
      const { parts, next } = takeSpeech(
        visibleProse(message.text),
        from,
        message.status === "done",
      );
      if (next !== from) this.offsets.set(message.key, next);
      for (const part of parts) this.speak(part);
    }
    const last = chat?.messages.at(-1)?.key ?? "";
    if (this.waiting() && this.asked !== last) {
      this.asked = last;
      this.speak(this.ask);
    }
    this.settle();
  };

  private speak(text: string) {
    if (this.state.silent) {
      this.set({ caption: text, mine: false });
      return;
    }
    this.queue.push({ text, audio: null });
    this.prepare();
    this.play();
  }

  private prepare() {
    for (const part of this.queue.slice(0, 2))
      part.audio ??= synthesize(part.text, savedVoice() ?? "Kore").catch(
        (error: unknown) => {
          if (!this.closed && !this.state.silent) {
            this.fail({ kind: "voice", error: readFailure(error) });
            this.set({ silent: true, caption: part.text, mine: false });
            this.hush();
            this.settle();
          }
          return null;
        },
      );
  }

  private play() {
    if (this.playing || !this.queue.length || this.closed) return;
    const part = this.queue[0];
    this.playing = true;
    void part.audio?.then((url) => {
      if (this.queue[0] !== part) {
        if (url) URL.revokeObjectURL(url);
        return;
      }
      if (!url) return this.finishPart();
      this.url = url;
      this.player.src = url;
      this.player.playbackRate = this.state.speed;
      this.set({ caption: part.text, mine: false, phase: "speaking" });
      this.player.play().catch(() => this.finishPart());
    });
  }

  private finishPart() {
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
    this.playing = false;
    this.queue.shift();
    this.prepare();
    this.play();
    this.settle();
  }

  private hush() {
    const rest = this.queue.slice(this.url ? 1 : 0);
    this.queue = [];
    this.playing = false;
    this.player.pause();
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
    for (const part of rest)
      void part.audio?.then((url) => url && URL.revokeObjectURL(url));
  }

  private settle() {
    if (this.closed) return;
    const active = this.chats.get(this.key)?.active;
    this.set({
      phase: this.hearing.speaking
        ? "hearing"
        : this.url
          ? "speaking"
          : this.listening || active || this.queue.length
            ? "thinking"
            : this.waiting()
              ? "waiting"
              : "listening",
    });
  }

  private set(patch: Partial<VoiceCallState>) {
    const next = { ...this.state, ...patch };
    if (
      (Object.keys(patch) as (keyof VoiceCallState)[]).every(
        (name) => next[name] === this.state[name],
      )
    )
      return;
    this.state = next;
    this.emit();
  }

  private emit() {
    for (const listener of this.listeners) listener();
  }
}
