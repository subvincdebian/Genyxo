const plans = [
  [10, [16]],
  [16, [28]],
  [26, [44]],
  [18, [32, 32]],
  [24, [43, 43]],
  [16, [27, 27, 27, 27]],
  [18, [31, 31, 31, 31]],
  [22, [38, 38, 39, 39]],
  [22, [36, 36, 36, 37, 37]],
  [26, [43, 43, 43, 43, 44]],
] as const;
const centers = [
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
] as const;

const powers = new Uint8Array(512);
const logs = new Uint8Array(256);
for (let index = 0, value = 1; index < 255; index += 1) {
  powers[index] = powers[index + 255] = value;
  logs[value] = index;
  value = (value << 1) ^ (value > 127 ? 0x11d : 0);
}
const times = (left: number, right: number) =>
  left && right ? powers[logs[left] + logs[right]] : 0;

export function correction(data: readonly number[], size: number): number[] {
  let divisor = [1];
  for (let index = 0; index < size; index += 1) {
    const next = [...divisor, 0];
    for (let at = 0; at < divisor.length; at += 1)
      next[at + 1] ^= times(divisor[at], powers[index]);
    divisor = next;
  }
  const rest = [...data, ...Array<number>(size).fill(0)];
  for (let index = 0; index < data.length; index += 1) {
    const factor = rest[index];
    for (let at = 0; at < divisor.length; at += 1)
      rest[index + at] ^= times(divisor[at], factor);
  }
  return rest.slice(data.length);
}

function codewords(bytes: Uint8Array, version: number): number[] {
  const [size, blocks] = plans[version - 1];
  const capacity = blocks.reduce<number>((sum, block) => sum + block, 0);
  const bits: number[] = [];
  const put = (value: number, length: number) => {
    for (let at = length - 1; at >= 0; at -= 1) bits.push((value >> at) & 1);
  };
  put(4, 4);
  put(bytes.length, version < 10 ? 8 : 16);
  for (const byte of bytes) put(byte, 8);
  put(0, Math.min(4, capacity * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const words: number[] = [];
  for (let at = 0; at < bits.length; at += 8)
    words.push(Number.parseInt(bits.slice(at, at + 8).join(""), 2));
  for (let pad = 0xec; words.length < capacity; pad ^= 0xec ^ 0x11)
    words.push(pad);
  let from = 0;
  const parts = blocks.map((block) => words.slice(from, (from += block)));
  const checks = parts.map((part) => correction(part, size));
  const longest = Math.max(...blocks);
  return [
    ...Array.from({ length: longest }, (_, at) =>
      parts.flatMap((part) => (at < part.length ? [part[at]] : [])),
    ).flat(),
    ...Array.from({ length: size }, (_, at) =>
      checks.map((check) => check[at]),
    ).flat(),
  ];
}

const masks: readonly ((row: number, column: number) => boolean)[] = [
  (row, column) => (row + column) % 2 === 0,
  (row) => row % 2 === 0,
  (_row, column) => column % 3 === 0,
  (row, column) => (row + column) % 3 === 0,
  (row, column) => (Math.floor(row / 2) + Math.floor(column / 3)) % 2 === 0,
  (row, column) => ((row * column) % 2) + ((row * column) % 3) === 0,
  (row, column) => (((row * column) % 2) + ((row * column) % 3)) % 2 === 0,
  (row, column) => (((row + column) % 2) + ((row * column) % 3)) % 2 === 0,
];

function checked(value: number, length: number, divisor: number) {
  let rest = value << length;
  const width = divisor.toString(2).length;
  while (rest.toString(2).length >= width && rest)
    rest ^= divisor << (rest.toString(2).length - width);
  return (value << length) | rest;
}

type Grid = boolean[][];
function penalty(grid: Grid): number {
  const size = grid.length;
  let score = 0;
  const lines = [
    ...grid,
    ...grid.map((_, column) => grid.map((row) => row[column])),
  ];
  for (const line of lines) {
    let run = 1;
    for (let at = 1; at <= size; at += 1) {
      if (at < size && line[at] === line[at - 1]) run += 1;
      else {
        if (run >= 5) score += run - 2;
        run = 1;
      }
    }
    const text = line.map((dark) => (dark ? "1" : "0")).join("");
    for (let at = 0; at + 11 <= size; at += 1) {
      const part = text.slice(at, at + 11);
      if (part === "10111010000" || part === "00001011101") score += 40;
    }
  }
  for (let row = 1; row < size; row += 1)
    for (let column = 1; column < size; column += 1) {
      const dark = grid[row][column];
      if (
        dark === grid[row - 1][column] &&
        dark === grid[row][column - 1] &&
        dark === grid[row - 1][column - 1]
      )
        score += 3;
    }
  const share = grid.flat().filter(Boolean).length / size ** 2;
  return score + Math.floor(Math.abs(share * 100 - 50) / 5) * 10;
}

export function qrCode(value: string): readonly (readonly boolean[])[] {
  const bytes = new TextEncoder().encode(value);
  const version =
    plans.findIndex(([, blocks], index) => {
      const capacity = blocks.reduce<number>((sum, block) => sum + block, 0);
      return bytes.length + (index < 9 ? 2 : 3) <= capacity;
    }) + 1;
  if (!version) throw new RangeError("The text is too long for a QR code");
  const size = version * 4 + 17;
  const grid: Grid = Array.from({ length: size }, () =>
    Array<boolean>(size).fill(false),
  );
  const fixed: Grid = grid.map((row) => [...row]);
  const set = (row: number, column: number, dark: boolean) => {
    if (row < 0 || column < 0 || row >= size || column >= size) return;
    grid[row][column] = dark;
    fixed[row][column] = true;
  };
  for (let at = 0; at < size; at += 1) {
    set(6, at, at % 2 === 0);
    set(at, 6, at % 2 === 0);
  }
  for (const [top, left] of [
    [3, 3],
    [3, size - 4],
    [size - 4, 3],
  ])
    for (let row = -4; row <= 4; row += 1)
      for (let column = -4; column <= 4; column += 1) {
        const ring = Math.max(Math.abs(row), Math.abs(column));
        set(top + row, left + column, ring !== 2 && ring !== 4);
      }
  const places: readonly number[] = centers[version - 1];
  for (const row of places)
    for (const column of places) {
      const last = size - 7;
      if (
        (row === 6 && column === 6) ||
        (row === 6 && column === last) ||
        (row === last && column === 6)
      )
        continue;
      for (let down = -2; down <= 2; down += 1)
        for (let right = -2; right <= 2; right += 1)
          set(
            row + down,
            column + right,
            Math.max(Math.abs(down), Math.abs(right)) !== 1,
          );
    }
  const describe = (mask: number) => {
    const bits = checked(mask, 10, 0x537) ^ 0x5412;
    const bit = (at: number) => ((bits >> at) & 1) === 1;
    for (let at = 0; at <= 5; at += 1) set(at, 8, bit(at));
    set(7, 8, bit(6));
    set(8, 8, bit(7));
    set(8, 7, bit(8));
    for (let at = 9; at < 15; at += 1) set(8, 14 - at, bit(at));
    for (let at = 0; at < 8; at += 1) set(8, size - 1 - at, bit(at));
    for (let at = 8; at < 15; at += 1) set(size - 15 + at, 8, bit(at));
    set(size - 8, 8, true);
  };
  describe(0);
  if (version >= 7) {
    const bits = checked(version, 12, 0x1f25);
    for (let at = 0; at < 18; at += 1) {
      const dark = ((bits >> at) & 1) === 1;
      const near = size - 11 + (at % 3);
      set(Math.floor(at / 3), near, dark);
      set(near, Math.floor(at / 3), dark);
    }
  }
  const words = codewords(bytes, version);
  let at = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step += 1) {
      const up = ((right + 1) & 2) === 0;
      const row = up ? size - 1 - step : step;
      for (const column of [right, right - 1]) {
        if (fixed[row][column]) continue;
        grid[row][column] =
          at < words.length * 8 &&
          ((words[at >> 3] >> (7 - (at & 7))) & 1) === 1;
        at += 1;
      }
    }
  }
  const flip = (mask: number) => {
    for (let row = 0; row < size; row += 1)
      for (let column = 0; column < size; column += 1)
        if (!fixed[row][column] && masks[mask](row, column))
          grid[row][column] = !grid[row][column];
  };
  let best = 0;
  let least = Infinity;
  for (let mask = 0; mask < 8; mask += 1) {
    flip(mask);
    describe(mask);
    const score = penalty(grid);
    if (score < least) {
      least = score;
      best = mask;
    }
    flip(mask);
  }
  flip(best);
  describe(best);
  return grid;
}

export const qrPath = (grid: readonly (readonly boolean[])[]) =>
  grid
    .flatMap((row, top) =>
      row.map((dark, left) => (dark ? `M${left} ${top}h1v1h-1z` : "")),
    )
    .join("");
