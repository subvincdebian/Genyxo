// Quiet interface sounds, synthesised with Web Audio (no audio files to load).
// Off by default; the visitor's choice is remembered. Nothing plays until the
// visitor turns sound on, and never before the browser allows audio (a user
// gesture), so sounds are not queued up and released all at once.

export type UiSound = "hover" | "tick" | "send" | "open" | "close" | "success" | "toggle";

const KEY = "gx-sound";
const listeners = new Set<() => void>();
let enabled = false;
let loaded = false;
let context: AudioContext | null = null;
let output: GainNode | null = null;
let noise: AudioBuffer | null = null;
let lastHover = 0;

function read() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try { enabled = window.localStorage.getItem(KEY) === "on"; } catch { enabled = false; }
  if (enabled) {
    // Audio may start only after a gesture; resume on the first one.
    const wake = () => { ensure(); window.removeEventListener("pointerdown", wake); window.removeEventListener("keydown", wake); };
    window.addEventListener("pointerdown", wake, { once: true });
    window.addEventListener("keydown", wake, { once: true });
  }
}

function ensure() {
  if (typeof window === "undefined") return null;
  if (!context) {
    const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Context) return null;
    context = new Context();
    const compressor = context.createDynamicsCompressor();
    output = context.createGain();
    output.gain.value = .55;
    output.connect(compressor).connect(context.destination);
    noise = context.createBuffer(1, context.sampleRate * .6, context.sampleRate);
    const data = noise.getChannelData(0);
    for (let index = 0; index < data.length; index++) data[index] = Math.random() * 2 - 1;
  }
  if (context.state === "suspended") void context.resume();
  return context;
}

export function getSoundEnabled() { read(); return enabled; }
export function subscribeSound(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }

export function setSoundEnabled(value: boolean) {
  read();
  enabled = value;
  try { window.localStorage.setItem(KEY, value ? "on" : "off"); } catch { /* private mode: keep it for this visit */ }
  if (value) { ensure(); window.setTimeout(() => playSound("toggle"), 40); }
  listeners.forEach(listener => listener());
}

function tone(at: number, from: number, to: number, length: number, gain: number, type: OscillatorType = "sine") {
  if (!context || !output) return;
  const osc = context.createOscillator(), amp = context.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, at);
  osc.frequency.exponentialRampToValueAtTime(to, at + length);
  amp.gain.setValueAtTime(0, at);
  amp.gain.linearRampToValueAtTime(gain, at + .006);
  amp.gain.exponentialRampToValueAtTime(.0001, at + length);
  osc.connect(amp).connect(output);
  osc.start(at);
  osc.stop(at + length + .02);
}

function air(at: number, from: number, to: number, length: number, gain: number, q = 1.4) {
  if (!context || !output || !noise) return;
  const source = context.createBufferSource(), filter = context.createBiquadFilter(), amp = context.createGain();
  source.buffer = noise;
  filter.type = "bandpass";
  filter.Q.value = q;
  filter.frequency.setValueAtTime(from, at);
  filter.frequency.exponentialRampToValueAtTime(to, at + length);
  amp.gain.setValueAtTime(0, at);
  amp.gain.linearRampToValueAtTime(gain, at + length * .35);
  amp.gain.exponentialRampToValueAtTime(.0001, at + length);
  source.connect(filter).connect(amp).connect(output);
  source.start(at);
  source.stop(at + length + .02);
}

export function playSound(sound: UiSound) {
  read();
  if (!enabled || !context || context.state !== "running") return;
  const now = context.currentTime + .005;
  switch (sound) {
    case "hover": {
      const time = performance.now();
      if (time - lastHover < 70) return;
      lastHover = time;
      tone(now, 2600, 2200, .03, .012);
      return;
    }
    case "tick": tone(now, 1700, 1100, .05, .05); air(now, 5000, 3000, .03, .02, 2); return;
    case "send": air(now, 500, 3800, .32, .09, 1.1); tone(now + .02, 420, 880, .2, .02, "triangle"); return;
    case "open": air(now, 260, 2400, .55, .08, .9); tone(now, 220, 660, .5, .035); return;
    case "close": air(now, 2400, 300, .4, .06, .9); tone(now, 620, 240, .35, .025); return;
    case "success": tone(now, 880, 880, .32, .045); tone(now + .09, 1318, 1318, .42, .04); return;
    case "toggle": tone(now, 660, 990, .12, .04); tone(now + .07, 990, 1320, .16, .035); return;
  }
}
