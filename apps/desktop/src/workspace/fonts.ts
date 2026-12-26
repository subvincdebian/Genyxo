import {
  findFont,
  FONT_OPTIONS,
  REPLY_FONT_OPTIONS,
  type FontOption,
} from "@/shared/lib/fonts";
import { api } from "./api";

export { FONT_OPTIONS, REPLY_FONT_OPTIONS };
const ready = new Map<string, Promise<void>>();

const familyOf = (font: FontOption) =>
  font.google?.split(":")[0].replaceAll("+", " ") ?? "";
export const stackOf = (id: string) => findFont(id)?.stack ?? "";

const bytesOf = (data: string) =>
  Uint8Array.from(atob(data), (char) => char.charCodeAt(0));

export function loadFont(id: string): Promise<void> {
  const font = findFont(id);
  if (!font?.google) return Promise.resolve();
  const known = ready.get(id);
  if (known) return known;
  const family = familyOf(font);
  const loading = api.font(id).then(async (faces) => {
    const loaded = await Promise.all(
      faces.map(({ data, weight, range }) =>
        new FontFace(family, bytesOf(data), {
          weight,
          unicodeRange: range,
        }).load(),
      ),
    );
    for (const face of loaded) document.fonts.add(face);
  });
  ready.set(id, loading);
  loading.catch(() => ready.delete(id));
  return loading;
}
