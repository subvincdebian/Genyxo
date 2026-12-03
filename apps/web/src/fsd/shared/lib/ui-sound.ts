// Quiet interface sounds, synthesised with Web Audio (no audio files to load).
// Off by default; the visitor's choice is remembered. Nothing plays until the
// visitor turns sound on, and never before the browser allows audio (a user
// gesture), so sounds are not queued up and released all at once.

export type UiSound = "hover" | "tick" | "send" | "open" | "close" | "success" | "toggle" | "payment";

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
  if (!enabled) return;
  // Pages without the home sound toggle create the context on the first
  // sound; inside a click handler the browser lets it start right away.
  const audio = ensure();
  if (!audio) return;
  if (audio.state !== "running") {
    // resume() inside a click settles almost at once; a late resume (no
    // gesture yet) is dropped so sounds never pile up and play later.
    if (sound === "hover") return;
    const asked = performance.now();
    void audio.resume().then(() => {
      if (audio.state === "running" && performance.now() - asked < 250) playSound(sound);
    }, () => {});
    return;
  }
  const now = audio.currentTime + .005;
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
    case "payment":
      // A rising major arpeggio (C6 E6 G6 C7) over a soft shimmer.
      [1046.5, 1318.5, 1568, 2093].forEach((pitch, index) => tone(now + index * .085, pitch, pitch, .55 - index * .05, .04 - index * .004));
      tone(now + .34, 523.25, 523.25, .8, .018, "triangle");
      air(now + .3, 6000, 9000, .7, .012, 3);
      return;
  }
}

/**
 * For a sound that is not a reply to a click, such as a page that opens on
 * its own after a payment: plays now if the browser already allows audio,
 * or on the visitor's first tap or key within `windowMs`, and never later.
 * Nothing happens while interface sounds are off.
 */
export function playSoundSoon(sound: UiSound, windowMs = 4000): () => void {
  read();
  if (!enabled || typeof window === "undefined") return () => {};
  const audio = ensure();
  if (audio?.state === "running") {
    playSound(sound);
    return () => {};
  }
  const deadline = Date.now() + windowMs;
  let played = false;
  // The gesture and the resume() below can both succeed; play only once.
  const once = () => {
    if (played || Date.now() > deadline + 300) return;
    played = true;
    playSound(sound);
  };
  const tryPlay = () => {
    cancel();
    if (Date.now() > deadline) return;
    const ready = ensure();
    if (!ready) return;
    if (ready.state === "running") once();
    else void ready.resume().then(once, () => {});
  };
  const cancel = () => {
    window.removeEventListener("pointerdown", tryPlay);
    window.removeEventListener("keydown", tryPlay);
    window.clearTimeout(timer);
  };
  window.addEventListener("pointerdown", tryPlay, { once: true });
  window.addEventListener("keydown", tryPlay, { once: true });
  const timer = window.setTimeout(cancel, windowMs);
  // Some browsers allow audio on pages reached from a site the visitor
  // already used; resume() then succeeds without a gesture.
  void audio?.resume().then(() => { if (context?.state === "running") { cancel(); once(); } }, () => {});
  return cancel;
}
