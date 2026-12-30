export type Tip = Readonly<{ text: string; keys: string }>;
type Size = Readonly<{ width: number; height: number }>;
type Box = Size & Readonly<{ left: number; top: number }>;

const ending =
  /^([\s\S]*?)\s*\(((?:(?:Ctrl|Alt|Shift|Win)\+)+[^\s()]+|[⌃⌥⇧⌘]+[^\s()]+|F\d{1,2}|Esc)\)$/;
const EDGE = 8;
const GAP = 7;

export function splitTip(value: string): Tip {
  const clean = value.trim();
  const found = ending.exec(clean);
  return found?.[1]
    ? { text: found[1], keys: found[2] }
    : { text: clean, keys: "" };
}

const clamp = (value: number, size: number, room: number) =>
  Math.round(Math.max(EDGE, Math.min(value, room - size - EDGE)));

export function placeTip(
  owner: Box,
  tip: Size,
  room: Size,
  beside: boolean,
  above = false,
) {
  const middle = owner.left + (owner.width - tip.width) / 2;
  const right = owner.left + owner.width + GAP;
  if (beside && right + tip.width + EDGE <= room.width)
    return {
      left: Math.round(right),
      top: clamp(
        owner.top + (owner.height - tip.height) / 2,
        tip.height,
        room.height,
      ),
    };
  const under = owner.top + owner.height + GAP;
  const over = owner.top - tip.height - GAP;
  return {
    left: clamp(middle, tip.width, room.width),
    top: clamp(
      (above || under + tip.height + EDGE > room.height) && over >= EDGE
        ? over
        : under,
      tip.height,
      room.height,
    ),
  };
}
