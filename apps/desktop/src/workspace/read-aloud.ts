import { tunePlayer } from "./audio.ts";
import { takeSpeech } from "./speech.ts";
import { currentVoice, savedSpeed, synthesize } from "./voice-call.ts";

export type Reading = Readonly<{ key: string; phase: "loading" | "playing" }>;

const player = new Audio();
const listeners = new Set<() => void>();
let reading: Reading | null = null;
let turn = 0;

export const readingNow = () => reading;
export function onReading(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function set(next: Reading | null) {
  reading = next;
  for (const listener of listeners) listener();
}

export function stopReading() {
  turn += 1;
  player.pause();
  player.removeAttribute("src");
  if (reading) set(null);
}

const play = (url: string) =>
  new Promise<void>((resolve, reject) => {
    player.onended = () => resolve();
    player.onpause = () => resolve();
    player.onerror = () => reject(new Error("audio"));
    player.src = url;
    player.playbackRate = savedSpeed();
    tunePlayer(player)
      .then(() => player.play())
      .catch(reject);
  });

export async function readAloud(
  key: string,
  text: string,
  fail: (error: unknown) => void,
) {
  stopReading();
  const mine = turn;
  const { parts } = takeSpeech(text, 0, true);
  if (!parts.length) return;
  const voice = currentVoice();
  set({ key, phase: "loading" });
  const load = (index: number) => {
    const part = parts[index];
    if (!part) return null;
    const audio = synthesize(part, voice);
    audio.catch(() => {});
    return audio;
  };
  let next = load(0);
  try {
    for (let index = 0; next; index += 1) {
      const url = await next;
      if (turn !== mine) return URL.revokeObjectURL(url);
      next = load(index + 1);
      set({ key, phase: "playing" });
      await play(url).finally(() => URL.revokeObjectURL(url));
      if (turn !== mine) {
        void next?.then(URL.revokeObjectURL, () => {});
        return;
      }
    }
    set(null);
  } catch (error) {
    if (turn !== mine) return;
    stopReading();
    fail(error);
  }
}
