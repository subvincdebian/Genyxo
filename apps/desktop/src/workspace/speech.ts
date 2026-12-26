const fenceAt = /(?:^|\n)[ \t]*```/;

export const plain = (source: string) =>
  source
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/^[ \t]*(?:#{1,6}|[-*+>]|\d+[.)])[ \t]+/gm, "")
    .replace(/^[ \t]*\|?[ \t:|-]+\|[ \t:|-]*$/gm, "")
    .replace(/[*~`]+/g, "")
    .replace(/\|/g, " ")
    .replace(/(^|\W)_+|_+(?=\W|$)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

export function takeSpeech(
  source: string,
  from: number,
  final: boolean,
): Readonly<{ parts: readonly string[]; next: number }> {
  const found: string[] = [];
  let next = from;
  while (next < source.length) {
    const rest = source.slice(next);
    const fence = fenceAt.exec(rest);
    if (fence?.index === 0) {
      const start = fence[0].length;
      const end = rest.indexOf("\n```", start);
      if (end < 0) {
        if (final) next = source.length;
        break;
      }
      const line = rest.indexOf("\n", end + 1);
      next += line < 0 ? rest.length : line;
      continue;
    }
    const region = fence ? rest.slice(0, fence.index) : rest;
    const sentence = /^[\s\S]*?(?:[.!?…]+["»”)]*(?=\s)|\S[ \t]*\n+)/.exec(
      region,
    );
    const piece = sentence?.[0] ?? (final || fence ? region : "");
    if (!piece) break;
    next += piece.length;
    const words = plain(piece);
    if (/[\p{L}\p{N}]/u.test(words)) found.push(words);
  }
  const parts: string[] = [];
  for (const words of found.flatMap(split)) {
    const last = parts.at(-1);
    if (last !== undefined && last.length + words.length < 300)
      parts[parts.length - 1] = `${last} ${words}`;
    else parts.push(words);
  }
  return { parts, next };
}

function split(words: string): readonly string[] {
  if (words.length <= 600) return [words];
  const at = words.lastIndexOf(" ", 600);
  const cut = at > 0 ? at : 600;
  return [words.slice(0, cut), ...split(words.slice(cut).trim())];
}

export function wav(pcm: Uint8Array, rate: number): Uint8Array {
  const file = new Uint8Array(44 + pcm.length);
  const view = new DataView(file.buffer);
  const word = (at: number, value: string) =>
    [...value].forEach((char, index) =>
      view.setUint8(at + index, char.charCodeAt(0)),
    );
  word(0, "RIFF");
  view.setUint32(4, 36 + pcm.length, true);
  word(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  word(36, "data");
  view.setUint32(40, pcm.length, true);
  file.set(pcm, 44);
  return file;
}

const containers: readonly (readonly [string, number, string])[] = [
  ["RIFF", 0, "audio/wav"],
  ["OggS", 0, "audio/ogg"],
  ["fLaC", 0, "audio/flac"],
  ["ID3", 0, "audio/mpeg"],
  ["ftyp", 4, "audio/mp4"],
  ["\x1aE\xdf\xa3", 0, "audio/webm"],
];

function container(bytes: Uint8Array): string | null {
  const head = String.fromCharCode(...bytes.subarray(0, 12));
  return (
    containers.find(([mark, at]) => head.startsWith(mark, at))?.[2] ?? null
  );
}

export function decodeSpeech(audio: string, mimeType: string) {
  const bytes = Uint8Array.from(atob(audio), (char) => char.charCodeAt(0));
  const known = container(bytes);
  if (known) return { bytes, type: known };
  if (/^audio\/(?:mpeg|mp3|aac)/i.test(mimeType))
    return { bytes, type: mimeType };
  const rate = Number(/rate=(\d+)/.exec(mimeType)?.[1] ?? 24_000);
  return { bytes: wav(bytes, rate), type: "audio/wav" };
}

export type Hearing = Readonly<{
  floor: number;
  speaking: boolean;
  loud: number;
  still: number;
}>;
export const quiet: Hearing = {
  floor: 0.004,
  speaking: false,
  loud: 0,
  still: 0,
};

export function hear(
  now: Hearing,
  level: number,
  elapsed: number,
  playing: boolean,
): Hearing {
  const bar = Math.max(0.012, now.floor * 3.2) * (playing ? 2.2 : 1);
  const loud = level > bar ? now.loud + elapsed : 0;
  const still = level > bar * 0.6 ? 0 : now.still + elapsed;
  return {
    floor: now.speaking
      ? now.floor
      : now.floor + (Math.min(level, 0.05) - now.floor) * 0.04,
    speaking: now.speaking ? still < 900 : loud >= (playing ? 260 : 130),
    loud,
    still,
  };
}
