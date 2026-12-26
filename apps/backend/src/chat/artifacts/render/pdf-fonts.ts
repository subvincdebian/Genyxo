export type FontName =
  | "regular"
  | "italic"
  | "bold"
  | "boldItalic"
  | "light"
  | "heavy"
  | "mono"
  | "math"
  | "mathItalic"
  | "mathBold"
  | "ams"
  | "script"
  | "fraktur"
  | "size1"
  | "size2"
  | "size3"
  | "size4";

const FILES: Readonly<Record<FontName, string>> = {
  regular:
    require.resolve("@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf"),
  italic:
    require.resolve("@expo-google-fonts/inter/400Regular_Italic/Inter_400Regular_Italic.ttf"),
  bold: require.resolve("@expo-google-fonts/inter/600SemiBold/Inter_600SemiBold.ttf"),
  boldItalic:
    require.resolve("@expo-google-fonts/inter/600SemiBold_Italic/Inter_600SemiBold_Italic.ttf"),
  light:
    require.resolve("@expo-google-fonts/inter/300Light/Inter_300Light.ttf"),
  heavy:
    require.resolve("@expo-google-fonts/inter/800ExtraBold/Inter_800ExtraBold.ttf"),
  mono: require.resolve("katex/dist/fonts/KaTeX_Typewriter-Regular.ttf"),
  math: require.resolve("katex/dist/fonts/KaTeX_Main-Regular.ttf"),
  mathItalic: require.resolve("katex/dist/fonts/KaTeX_Math-Italic.ttf"),
  mathBold: require.resolve("katex/dist/fonts/KaTeX_Main-Bold.ttf"),
  ams: require.resolve("katex/dist/fonts/KaTeX_AMS-Regular.ttf"),
  script: require.resolve("katex/dist/fonts/KaTeX_Script-Regular.ttf"),
  fraktur: require.resolve("katex/dist/fonts/KaTeX_Fraktur-Regular.ttf"),
  size1: require.resolve("katex/dist/fonts/KaTeX_Size1-Regular.ttf"),
  size2: require.resolve("katex/dist/fonts/KaTeX_Size2-Regular.ttf"),
  size3: require.resolve("katex/dist/fonts/KaTeX_Size3-Regular.ttf"),
  size4: require.resolve("katex/dist/fonts/KaTeX_Size4-Regular.ttf"),
};

type Face = Readonly<{
  unitsPerEm: number;
  hasGlyphForCodePoint: (point: number) => boolean;
  glyphForCodePoint: (point: number) => Readonly<{
    bbox: Readonly<{ minX: number; minY: number; maxX: number; maxY: number }>;
  }>;
}>;
type Opened = PDFKit.PDFDocument & { readonly _font: { readonly font: Face } };
export type Piece = Readonly<{ font: FontName; text: string; width: number }>;

const spare: readonly FontName[] = ["regular", "math", "ams"];
const swaps: Readonly<Record<string, string>> = {
  "‑": "-",
  "✓": "√",
  "✔": "√",
  "\u202f": "\u00a0",
  "\u2009": " ",
};

export class PdfFonts {
  private readonly faces = new Map<FontName, Face>();
  private readonly widths = new Map<string, number>();

  constructor(readonly doc: PDFKit.PDFDocument) {}

  use(name: FontName, size: number) {
    if (!this.faces.has(name)) this.doc.registerFont(name, FILES[name]);
    this.doc.font(name).fontSize(size);
    if (!this.faces.has(name))
      this.faces.set(name, (this.doc as Opened)._font.font);
  }

  private face(name: FontName) {
    if (!this.faces.has(name)) this.use(name, 10);
    return this.faces.get(name) as Face;
  }

  has(name: FontName, char: string) {
    return this.face(name).hasGlyphForCodePoint(char.codePointAt(0) ?? 0);
  }

  extent(name: FontName, char: string, size: number) {
    const face = this.face(name);
    const { bbox } = face.glyphForCodePoint(char.codePointAt(0) ?? 0);
    const scale = size / face.unitsPerEm;
    return { top: bbox.maxY * scale, bottom: -bbox.minY * scale };
  }

  width(name: FontName, text: string, size: number) {
    const key = `${name}\n${text}`;
    let width = this.widths.get(key);
    if (width === undefined) {
      this.use(name, 100);
      width = this.doc.widthOfString(text) / 100;
      this.widths.set(key, width);
    }
    return width * size;
  }

  pieces(wanted: FontName, text: string, size: number): Piece[] {
    const out: { font: FontName; text: string }[] = [];
    for (const raw of text) {
      if (/[\u200b-\u200f\u2060-\u2064\ufeff]|\ufe0e|\ufe0f/u.test(raw))
        continue;
      const char = this.has(wanted, raw) ? raw : (swaps[raw] ?? raw);
      const font = [wanted, ...spare].find((name) => this.has(name, char));
      if (!font) continue;
      const last = out.at(-1);
      if (last?.font === font) last.text += char;
      else out.push({ font, text: char });
    }
    return out.map((piece) => ({
      ...piece,
      width: this.width(piece.font, piece.text, size),
    }));
  }

  draw(name: FontName, text: string, size: number, x: number, y: number) {
    this.use(name, size);
    this.doc.text(text, x, y, {
      lineBreak: false,
      baseline: "alphabetic",
    });
  }
}
