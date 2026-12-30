const LINE = 400;
const HEAD = 2_500;
const TAIL = 5_000;
const NOTABLE = 2_500;

const ESC = String.fromCharCode(27);
const BELL = String.fromCharCode(7);
const ansi = new RegExp(
  `${ESC}(?:\\[[0-?]*[ -/]*[@-~]|\\][^${BELL}${ESC}]*(?:${BELL}|${ESC}\\\\)|[@-Z\\\\-_])`,
  "g",
);
const notable =
  /\b(?:error|fail(?:ed|ure|ing)?|warn(?:ing)?|panic|exception|fatal|cannot|denied|not found)\b|✖|✗|●/i;

const shortLine = (line: string) =>
  line.length > LINE
    ? `${line.slice(0, LINE)} [${line.length - LINE} more characters]`
    : line;

function fold(lines: readonly string[]): string[] {
  const kept: string[] = [];
  let same = 0;
  const flush = () => {
    if (same) kept.push(`[the line above ${same} more times]`);
    same = 0;
  };
  for (const line of lines) {
    if (kept.length && line === kept.at(-1)) {
      if (line) same += 1;
      continue;
    }
    flush();
    kept.push(line);
  }
  flush();
  return kept;
}

export function tidyOutput(output: string): string {
  const lines = fold(
    output
      .replace(ansi, "")
      .replaceAll("\r\n", "\n")
      .split("\n")
      .map((line) =>
        shortLine(line.trimEnd().split("\r").at(-1)?.trimEnd() ?? ""),
      ),
  );
  const text = lines.join("\n").trim();
  if (text.length <= HEAD + TAIL + NOTABLE) return text;
  let from = 0;
  for (let size = 0; from < lines.length; from += 1) {
    size += (lines[from]?.length ?? 0) + 1;
    if (size > HEAD) break;
  }
  let to = lines.length;
  for (let size = 0; to > from; to -= 1) {
    size += (lines[to - 1]?.length ?? 0) + 1;
    if (size > TAIL) break;
  }
  const found: string[] = [];
  let size = 0;
  for (const line of lines.slice(from, to)) {
    if (!notable.test(line)) continue;
    size += line.length + 1;
    if (size > NOTABLE) break;
    found.push(line);
  }
  return [
    ...lines.slice(0, from),
    `[${to - from} lines left out${found.length ? ", the notable ones:" : ". Run a narrower command to see them."}]`,
    ...found,
    ...(found.length ? ["[end of the notable lines]"] : []),
    ...lines.slice(to),
  ].join("\n");
}

const NEAR = 6;

type Seen = Readonly<{ text: string; at: number }>;

export class ReadLog {
  private readonly seen = new Map<string, Map<string, Seen>>();

  fresh(chat: string, place: string, text: string, at: number): string {
    const reads = this.seen.get(chat) ?? new Map<string, Seen>();
    this.seen.set(chat, reads);
    const known = reads.get(place);
    if (
      text.length > 400 &&
      known?.text === text &&
      at > known.at &&
      at - known.at <= NEAR
    ) {
      reads.delete(place);
      return "[unchanged since you read it a moment ago, use the text from that result. Read it again if you no longer have it]";
    }
    reads.set(place, { text, at });
    return text;
  }

  forget(chat: string) {
    this.seen.delete(chat);
  }
}
