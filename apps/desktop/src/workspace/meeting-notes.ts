import { count, isRow, rows, strings, text } from "./values.ts";

export type Line = Readonly<{ at: number; text: string }>;
export type SavedMeeting = Readonly<{
  id: string;
  started: number;
  seconds: number;
  lines: readonly Line[];
}>;
export type Summary = Readonly<{
  title: string;
  summary: string;
  points: readonly string[];
  decisions: readonly string[];
  tasks: readonly Readonly<{ what: string; who: string; when: string }>[];
}>;
export type DocumentWords = Readonly<{
  title: string;
  points: string;
  decisions: string;
  tasks: string;
  transcript: string;
}>;

export const SEGMENT = 60;
const EARLY = 40;
const BREATH = 0.6;
export const MAX_TRANSCRIPT = 400_000;

export const shouldCut = (length: number, quiet: number) =>
  length >= SEGMENT || (length >= EARLY && quiet >= BREATH);

export function timeText(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const pair = (value: number) => String(value).padStart(2, "0");
  const hours = Math.floor(whole / 3_600);
  const rest = `${pair(Math.floor(whole / 60) % 60)}:${pair(whole % 60)}`;
  return hours ? `${hours}:${rest}` : rest;
}

export function readMeeting(raw: string | null): SavedMeeting | null {
  let value: unknown;
  try {
    value = JSON.parse(raw ?? "null");
  } catch {
    return null;
  }
  if (!isRow(value)) return null;
  const lines = rows(value.lines, (row) => {
    const said = text(row.text);
    return said ? { at: count(row.at), text: said } : null;
  });
  const id = text(value.id);
  return id && lines.length
    ? {
        id,
        started: count(value.started),
        seconds: count(value.seconds),
        lines,
      }
    : null;
}

export function readSummary(value: unknown): Summary {
  const row = isRow(value) ? value : {};
  return {
    title: text(row.title),
    summary: text(row.summary),
    points: strings(row.points),
    decisions: strings(row.decisions),
    tasks: rows(row.tasks, (item) => ({
      what: text(item.what),
      who: text(item.who),
      when: text(item.when),
    })),
  };
}

export const transcript = (lines: readonly Line[]) =>
  lines
    .map(({ at, text }) => `[${timeText(at)}] ${text}`)
    .join("\n")
    .slice(0, MAX_TRANSCRIPT);

const plain = (value: string) =>
  value
    .replace(/\s+/g, " ")
    .trim()
    .replace(/([\\`*_[\]<>#|~$])/g, "\\$1");

export function meetingDocument(
  meeting: Readonly<{ lines: readonly Line[] }>,
  summary: Summary | null,
  words: DocumentWords,
  about: string,
): string {
  const list = (title: string, items: readonly string[]) =>
    items.length
      ? [`## ${title}`, items.map((item) => `- ${item}`).join("\n")]
      : [];
  return [
    `# ${plain(summary?.title || words.title)}`,
    plain(about),
    ...(summary?.summary ? [plain(summary.summary)] : []),
    ...list(
      words.tasks,
      (summary?.tasks ?? []).map(({ what, who, when }) => {
        const more = [who, when].filter(Boolean).map(plain).join(", ");
        return `[ ] ${plain(what)}${more ? ` (${more})` : ""}`;
      }),
    ),
    ...list(words.decisions, (summary?.decisions ?? []).map(plain)),
    ...list(words.points, (summary?.points ?? []).map(plain)),
    `## ${words.transcript}`,
    ...meeting.lines.map(
      ({ at, text }) => `**${timeText(at)}** ${plain(text)}`,
    ),
  ].join("\n\n");
}
