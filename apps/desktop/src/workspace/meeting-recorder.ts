import { useSyncExternalStore } from "react";
import { api } from "./api";
import { encode } from "./attachments";
import { shaped } from "./audio";
import { readFailure, type FailureCode } from "./contracts";
import { interactions } from "./interactions";
import {
  readMeeting,
  shouldCut,
  type Line,
  type SavedMeeting,
} from "./meeting-notes";
import { openMicrophone, recordingFormat } from "./use-dictation";

const KEY = "genyxo.desktop.meeting.v1";
const AUDIBLE = 0.02;
const SILENCE = 0.004;
const LEAD = 0.6;
const RATE = 16_000;
const WAITS = [2_000, 5_000, 15_000, 30_000];

export type MeetingPhase =
  "off" | "left" | "starting" | "recording" | "paused" | "finishing";
export type MeetingView = Readonly<{
  phase: MeetingPhase;
  seconds: number;
  lines: readonly Line[];
  waiting: number;
  spent: number;
  problem: FailureCode | "microphone-lost" | null;
}>;
type Part = Readonly<{ part: number; at: number; audio: Blob }>;
type Segment = {
  recorder: MediaRecorder;
  at: number;
  loudest: number;
  quiet: number;
};
type Session = {
  id: string;
  started: number;
  computer: boolean;
  context: AudioContext;
  stream: MediaStream | null;
  bus: GainNode;
  mix: MediaStreamAudioDestinationNode;
  analyser: AnalyserNode;
  samples: Float32Array<ArrayBuffer>;
  now: AnalyserNode;
  moment: Float32Array<ArrayBuffer>;
  next: number;
  parts: number;
  segment: Segment | null;
  closing: Promise<void>;
};

const nothing: MeetingView = {
  phase: "off",
  seconds: 0,
  lines: [],
  waiting: 0,
  spent: 0,
  problem: null,
};
const wait = (time: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, time));

const loudest = (samples: Float32Array) =>
  samples.reduce((highest, sample) => Math.max(highest, Math.abs(sample)), 0);

class Meeting {
  private view = nothing;
  private readonly listeners = new Set<() => void>();
  private session: Session | null = null;
  private queue: Part[] = [];
  private sending: Promise<void> | null = null;
  private language = "";
  private saved: SavedMeeting | null = null;
  private turn = 0;
  private wake: () => void = () => {};

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  readonly snapshot = () => this.view;
  readonly meter = () => {
    const { session } = this;
    if (!session || this.view.phase !== "recording") return 0;
    session.now.getFloatTimeDomainData(session.moment);
    return Math.min(1, Math.sqrt(loudest(session.moment)) * 1.2);
  };

  private set(change: Partial<MeetingView>) {
    this.view = { ...this.view, ...change };
    for (const listener of this.listeners) listener();
  }

  restore() {
    if (this.view.phase !== "off") return;
    this.saved = readMeeting(localStorage.getItem(KEY));
    if (this.saved)
      this.set({
        phase: "left",
        seconds: this.saved.seconds,
        lines: this.saved.lines,
      });
  }

  async start(sources: Readonly<{ microphone: boolean; computer: boolean }>) {
    const turn = ++this.turn;
    this.release();
    this.queue = [];
    this.saved = null;
    localStorage.removeItem(KEY);
    this.view = nothing;
    this.set({ phase: "starting" });
    let stream: MediaStream | null = null;
    const context = new AudioContext();
    void context.resume();
    try {
      if (sources.computer) await api.sound.start();
      if (sources.microphone) stream = await openMicrophone();
      const bus = context.createGain();
      const mix = context.createMediaStreamDestination();
      const analyser = context.createAnalyser();
      analyser.fftSize = 32_768;
      const now = context.createAnalyser();
      now.fftSize = 2_048;
      bus.connect(mix);
      bus.connect(analyser);
      bus.connect(now);
      if (stream)
        context.createMediaStreamSource(shaped(stream, context)).connect(bus);
      if (turn !== this.turn) {
        stream?.getTracks().forEach((track) => track.stop());
        void context.close();
        return;
      }
      const { callLanguage } = interactions();
      this.language = callLanguage === "auto" ? "" : callLanguage;
      this.session = {
        id: crypto.randomUUID(),
        started: Date.now(),
        computer: sources.computer,
        context,
        stream,
        bus,
        mix,
        analyser,
        samples: new Float32Array(analyser.fftSize),
        now,
        moment: new Float32Array(now.fftSize),
        next: 0,
        parts: 0,
        segment: null,
        closing: Promise.resolve(),
      };
      stream?.getAudioTracks()[0]?.addEventListener("ended", () => {
        if (turn === this.turn) this.set({ problem: "microphone-lost" });
      });
      this.cut(this.session, true);
      this.set({ phase: "recording" });
      void this.listen(this.session, turn);
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      if (context.state !== "closed") void context.close();
      if (turn === this.turn) {
        void api.sound.stop().catch(() => undefined);
        this.set({ phase: "off" });
      }
      throw error;
    }
  }

  private async listen(session: Session, turn: number) {
    let last = performance.now();
    while (this.session === session && turn === this.turn) {
      const sound = await api.sound
        .read()
        .catch(() => wait(400).then(() => null));
      const now = performance.now();
      const passed = Math.min(5, (now - last) / 1_000);
      last = now;
      if (this.session !== session || this.view.phase !== "recording") continue;
      if (session.computer && sound?.length) this.play(session, sound);
      this.follow(session, passed);
    }
  }

  private play(session: Session, sound: Int16Array) {
    const { context, bus } = session;
    const piece = context.createBuffer(1, sound.length, RATE);
    const channel = piece.getChannelData(0);
    for (let index = 0; index < sound.length; index += 1)
      channel[index] = sound[index] / 32_768;
    const source = context.createBufferSource();
    source.buffer = piece;
    source.connect(bus);
    const at =
      session.next < context.currentTime
        ? context.currentTime + LEAD
        : session.next;
    source.start(at);
    session.next = at + piece.duration;
  }

  private follow(session: Session, passed: number) {
    const { segment, analyser, samples } = session;
    if (!segment) return;
    analyser.getFloatTimeDomainData(samples);
    const peak = loudest(samples);
    segment.loudest = Math.max(segment.loudest, peak);
    segment.quiet = peak < AUDIBLE ? segment.quiet + passed : 0;
    const seconds = this.view.seconds + passed;
    this.set({ seconds });
    if (shouldCut(seconds - segment.at, segment.quiet)) this.cut(session, true);
  }

  private cut(session: Session, more: boolean) {
    const old = session.segment;
    session.segment = null;
    if (more) {
      const recorder = new MediaRecorder(session.mix.stream, {
        mimeType: recordingFormat,
        audioBitsPerSecond: 32_000,
      });
      session.segment = {
        recorder,
        at: this.view.seconds,
        loudest: 0,
        quiet: 0,
      };
      recorder.start();
    }
    if (!old) return;
    const chunks: Blob[] = [];
    session.closing = new Promise((resolve) => {
      old.recorder.ondataavailable = ({ data }) => chunks.push(data);
      old.recorder.onstop = () => {
        if (old.loudest >= SILENCE && this.session === session) {
          this.queue.push({
            part: session.parts++,
            at: old.at,
            audio: new Blob(chunks),
          });
          this.set({ waiting: this.queue.length });
          this.send(session);
        }
        resolve();
      };
    });
    old.recorder.stop();
  }

  private send(session: Session) {
    this.sending ??= this.empty(session).finally(() => {
      this.sending = null;
    });
  }

  private async empty(session: Session) {
    let tries = 0;
    while (this.queue.length && this.session === session) {
      const [{ part, at, audio }] = this.queue;
      try {
        const heard = await api.meetingPart({
          meeting: session.id,
          part,
          audio: encode(new Uint8Array(await audio.arrayBuffer())),
          mimeType: recordingFormat,
          ...(this.language ? { language: this.language } : {}),
        });
        if (this.session !== session) return;
        tries = 0;
        this.queue.shift();
        if (heard.language) this.language = heard.language;
        this.set({
          waiting: this.queue.length,
          spent: this.view.spent + heard.spent,
          problem:
            this.view.problem === "microphone-lost" ? this.view.problem : null,
          lines: heard.text
            ? [...this.view.lines, { at, text: heard.text }]
            : this.view.lines,
        });
        this.keep(session);
      } catch (error) {
        if (this.session !== session) return;
        const { code } = readFailure(error);
        this.set({ problem: code });
        if (code === "credits" || code === "signed-out") {
          if (this.view.phase === "recording") this.pause();
          return;
        }
        const time = WAITS[Math.min(tries, WAITS.length - 1)];
        tries += 1;
        await Promise.race([
          wait(time),
          new Promise<void>((resolve) => {
            this.wake = resolve;
          }),
        ]);
      }
    }
  }

  private keep({ id, started }: Session) {
    const { seconds, lines } = this.view;
    if (!lines.length) return;
    this.saved = { id, started, seconds, lines };
    try {
      localStorage.setItem(KEY, JSON.stringify(this.saved));
    } catch {
      return;
    }
  }

  pause() {
    const { session } = this;
    if (!session || this.view.phase !== "recording") return;
    session.stream?.getTracks().forEach((track) => (track.enabled = false));
    this.set({ phase: "paused" });
    this.cut(session, false);
    void session.context.suspend();
  }

  resume() {
    const { session } = this;
    if (!session || this.view.phase !== "paused") return;
    session.stream?.getTracks().forEach((track) => (track.enabled = true));
    void session.context.resume();
    this.cut(session, true);
    this.set({ phase: "recording" });
    this.send(session);
  }

  async finish(): Promise<SavedMeeting | null> {
    const { session } = this;
    if (!session) {
      if (this.saved) this.set({ phase: "finishing" });
      return this.saved;
    }
    const { next, context } = session;
    const recording = this.view.phase === "recording";
    this.set({ phase: "finishing" });
    if (recording && next > context.currentTime)
      await wait((next - context.currentTime) * 1_000);
    if (this.session !== session) return null;
    this.cut(session, false);
    await session.closing;
    this.quiet(session);
    this.wake();
    this.send(session);
    while (this.queue.length && this.sending && this.session === session)
      await this.sending;
    if (this.session !== session) return null;
    this.queue = [];
    this.session = null;
    return this.saved;
  }

  skipWaiting() {
    this.queue = [];
    this.set({ waiting: 0 });
    this.wake();
  }

  private quiet(session: Session) {
    session.stream?.getTracks().forEach((track) => track.stop());
    void api.sound.stop().catch(() => undefined);
    void session.context.close().catch(() => undefined);
  }

  private release() {
    const { session } = this;
    this.session = null;
    if (!session) return;
    if (session.segment) session.segment.recorder.stop();
    this.quiet(session);
  }

  leave() {
    this.set({ phase: this.saved ? "left" : "off" });
  }

  clear() {
    this.turn += 1;
    this.release();
    this.queue = [];
    this.saved = null;
    localStorage.removeItem(KEY);
    this.view = nothing;
    this.set({});
  }
}

export const meeting = new Meeting();
export const useMeeting = () =>
  useSyncExternalStore(meeting.subscribe, meeting.snapshot);
