export type PictureSize = Readonly<{
  type: "png" | "jpeg";
  width: number;
  height: number;
}>;

export function pictureSize(data: Buffer): PictureSize | null {
  if (data.length > 24 && data.readUInt32BE(0) === 0x89504e47)
    return {
      type: "png",
      width: data.readUInt32BE(16),
      height: data.readUInt32BE(20),
    };
  if (data.length < 4 || data.readUInt16BE(0) !== 0xffd8) return null;
  let at = 2;
  while (at + 9 < data.length && data[at] === 0xff) {
    const marker = data[at + 1];
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      ![0xc4, 0xc8, 0xcc].includes(marker)
    )
      return {
        type: "jpeg",
        width: data.readUInt16BE(at + 7),
        height: data.readUInt16BE(at + 5),
      };
    at += 2 + data.readUInt16BE(at + 2);
  }
  return null;
}
