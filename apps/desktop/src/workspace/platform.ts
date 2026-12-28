type Held = Readonly<{
  ctrlKey: boolean;
  metaKey?: boolean;
}>;

const agent = typeof navigator === "undefined" ? "" : navigator.userAgent;
export const isMac = /Macintosh|Mac OS X/.test(agent);

export const commandKey = (event: Held, mac = isMac) =>
  mac ? Boolean(event.metaKey) : event.ctrlKey;

const signs = [
  ["Control", "⌃"],
  ["Alt", "⌥"],
  ["Shift", "⇧"],
  ["Ctrl", "⌘"],
] as const;
const chord = /(?:\b(?:Control|Ctrl|Alt|Shift)\+)+(?=\S)/g;
const single = /\b(?:Ctrl|Alt|Shift)\b(?!-)/g;

export const keySign = (name: string, mac = isMac) =>
  (mac && signs.find(([key]) => key === name)?.[1]) || name;

export function keyText(value: string, mac = isMac): string {
  if (!mac) return value;
  return value
    .replace(chord, (held) => {
      const names = held.split("+");
      return signs
        .filter(([name]) => names.includes(name))
        .map(([, sign]) => sign)
        .join("");
    })
    .replace(single, (name) => keySign(name, true));
}

const explorer = /(?:l[’']|el )?\b(?:Explorateur|Explorador|Explorer)\b/;
export function systemText(value: string, source: string, mac = isMac): string {
  if (!mac) return value;
  let next = value;
  if (source.includes("Windows")) next = next.replaceAll("Windows", "macOS");
  if (source.includes("Проводник"))
    next = next
      .replace(/Проводнике|Провіднику/, "Finder")
      .replace(explorer, (found) =>
        found.startsWith("l")
          ? "le Finder"
          : found.startsWith("el")
            ? "el Finder"
            : "Finder",
      );
  return keyText(next, true);
}
