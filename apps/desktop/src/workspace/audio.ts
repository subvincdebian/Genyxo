import {
  getAudioSettings,
  routeAudioOutput,
  setAudioSettings,
  subscribeAudioSettings,
} from "@/shared/lib/audio-settings";
import { blobOf } from "./attachments";

export { getAudioSettings, routeAudioOutput, setAudioSettings };
const old = "genyxo-microphone";
const known = localStorage.getItem(old);
if (known !== null) {
  if (known) setAudioSettings({ input: known });
  localStorage.removeItem(old);
}

let seen = getAudioSettings();
export const audioSnapshot = () => seen;
export const onAudio = (listener: () => void) =>
  subscribeAudioSettings(() => {
    seen = getAudioSettings();
    listener();
  });
onAudio(() => {});

export async function tunePlayer(player: HTMLAudioElement) {
  const { output, speaker } = getAudioSettings();
  player.volume = speaker;
  const sink = output === "default" ? "" : output;
  if (player.sinkId !== sink) await player.setSinkId(sink).catch(() => {});
}

export function shaped(
  stream: MediaStream,
  context: AudioContext,
): MediaStream {
  const { microphone } = getAudioSettings();
  if (microphone === 1) return stream;
  const gain = context.createGain();
  gain.gain.value = microphone;
  const target = context.createMediaStreamDestination();
  context.createMediaStreamSource(stream).connect(gain).connect(target);
  return target.stream;
}

export async function speakers() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter(
      ({ kind, label, deviceId }) =>
        kind === "audiooutput" &&
        label &&
        deviceId !== "default" &&
        deviceId !== "communications",
    )
    .map(({ deviceId, label }) => ({ id: deviceId, label }));
}

type Note = readonly [
  frequency: number,
  delay: number,
  level: number,
  length: number,
  shape: OscillatorType,
];
const melodies: Readonly<Record<string, readonly Note[]>> = {
  bell: [
    [1046.5, 0, 0.22, 0.22, "sine"],
    [1568, 0.075, 0.16, 0.22, "sine"],
  ],
  drop: [
    [880, 0, 0.2, 0.12, "sine"],
    [587.3, 0.09, 0.2, 0.3, "sine"],
  ],
  wood: [
    [392, 0, 0.3, 0.07, "triangle"],
    [523.3, 0.1, 0.3, 0.09, "triangle"],
  ],
  spark: [
    [1318.5, 0, 0.12, 0.14, "sine"],
    [1760, 0.06, 0.12, 0.14, "sine"],
    [2349.3, 0.12, 0.1, 0.36, "sine"],
  ],
};

export async function chime(name = "bell", own?: string) {
  if (name === "own" && own) {
    const url = URL.createObjectURL(blobOf(own));
    const player = new Audio(url);
    player.onended = () => URL.revokeObjectURL(url);
    await tunePlayer(player);
    await player.play();
    return;
  }
  const context = new AudioContext();
  try {
    await routeAudioOutput(context);
  } catch {
    await context.resume();
  }
  const start = context.currentTime + 0.02;
  const master = context.createGain();
  master.gain.value = 0.55 * getAudioSettings().speaker;
  master.connect(context.destination);
  for (const [frequency, delay, level, length, shape] of melodies[name] ??
    melodies.bell) {
    const tone = context.createOscillator();
    const gain = context.createGain();
    const at = start + delay;
    tone.type = shape;
    tone.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(level, at + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    tone.connect(gain).connect(master);
    tone.start(at);
    tone.stop(at + length + 0.02);
  }
  setTimeout(() => void context.close(), 900);
}
