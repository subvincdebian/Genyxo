export type Size = Readonly<{ width: number; height: number }>;
export type Device = Size & Readonly<{ name: string }>;

export const devices: readonly Device[] = [
  { name: "4K", width: 3_840, height: 2_160 },
  { name: "Laptop L", width: 1_440, height: 900 },
  { name: "Laptop", width: 1_280, height: 800 },
  { name: "iPad Air", width: 820, height: 1_180 },
  { name: "iPad Mini", width: 768, height: 1_024 },
  { name: "Surface Pro 7", width: 912, height: 1_368 },
  { name: "Surface Duo", width: 540, height: 720 },
  { name: "iPhone 15 Pro Max", width: 430, height: 932 },
  { name: "Galaxy S24 Ultra", width: 412, height: 915 },
  { name: "Pixel 8", width: 412, height: 915 },
  { name: "iPhone 15 Pro", width: 393, height: 852 },
  { name: "iPhone SE", width: 375, height: 667 },
];
export const SMALLEST = 240;
export const LARGEST = 3_840;
export const LEAST_SCALE = 0.25;

const side = (value: number) =>
  Math.round(Math.min(LARGEST, Math.max(SMALLEST, value || SMALLEST)));
export const sized = ({ width, height }: Size): Size => ({
  width: side(width),
  height: side(height),
});
export const turned = ({ width, height }: Size): Size => ({
  width: height,
  height: width,
});
export const deviceOf = (size: Size): Device | undefined =>
  devices.find(
    ({ width, height }) =>
      (width === size.width && height === size.height) ||
      (width === size.height && height === size.width),
  );

export const fits = (size: Size, room: Size | null) =>
  !room ||
  (size.width * LEAST_SCALE <= room.width &&
    size.height * LEAST_SCALE <= room.height);
export const within = (size: Size, room: Size): Size => ({
  width: Math.min(size.width, Math.floor(room.width / LEAST_SCALE)),
  height: Math.min(size.height, Math.floor(room.height / LEAST_SCALE)),
});

export function fitted(size: Size, room: Size): Size & { scale: number } {
  const scale = Math.min(1, room.width / size.width, room.height / size.height);
  return {
    width: Math.round(size.width * scale),
    height: Math.round(size.height * scale),
    scale,
  };
}
