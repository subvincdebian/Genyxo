export const wrap = (value: number, count: number) =>
  ((value % count) + count) % count;

export const distance = (item: number, position: number, count: number) =>
  wrap(item - position + count / 2, count) - count / 2;

export const landing = (position: number, velocity: number) =>
  Math.round(position + Math.max(-2, Math.min(2, velocity * 0.18)));

export type Motion = Readonly<{ position: number; velocity: number }>;

export function settle(
  { position, velocity }: Motion,
  target: number,
  seconds: number,
  damping = 1,
): Motion {
  const stiffness = (2 * Math.PI) / 0.38;
  let at = position;
  let speed = velocity;
  const step = 1 / 240;
  for (let left = Math.min(seconds, 0.064); left > 0; left -= step) {
    const part = Math.min(step, left);
    speed +=
      (stiffness * stiffness * (target - at) -
        2 * damping * stiffness * speed) *
      part;
    at += speed * part;
  }
  return Math.abs(target - at) < 0.0008 && Math.abs(speed) < 0.008
    ? { position: target, velocity: 0 }
    : { position: at, velocity: speed };
}
