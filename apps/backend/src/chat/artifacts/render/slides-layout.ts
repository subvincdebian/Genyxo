import {
  FIT_STEPS,
  slideBoxes,
  slidePalette,
  type Slide,
  type SlideBox,
  type SlidePalette,
  type SlidePart,
  type SlideStyle,
} from "@genyxo/contracts";
import {
  readDocument,
  readInline,
  type Block,
  type Inline,
} from "./document-model";
import { Printer, SIZE, type Look } from "./pdf";
import { pictureSize } from "./image-size";
import type { FontName } from "./pdf-fonts";

export const SLIDE_LEADING = 1.4;
export const TITLE_LEADING = 1.12;
export type Placed = Readonly<{
  part: SlidePart;
  box: SlideBox;
  ink: string;
  size: number;
  top: number;
  height: number;
  inlines: readonly Inline[];
  blocks: readonly Readonly<{ block: Block; top: number; height: number }>[];
}>;
export type Frame = Readonly<{
  x: number;
  y: number;
  width: number;
  height: number;
}>;

export const titleFace = ({ weight }: SlideStyle): FontName =>
  weight === "light" ? "light" : weight === "heavy" ? "heavy" : "bold";

export const slideLook = (palette: SlidePalette, ink: string): Look => ({
  top: 0,
  bottom: Infinity,
  tall: 1,
  ink,
  muted: palette.muted,
  line: palette.line,
  tint: palette.tint,
  link: palette.accent,
  leading: SLIDE_LEADING,
});

export function imageFrame(box: SlideBox, data: Buffer): Frame | null {
  const size = pictureSize(data);
  if (!size?.width || !size.height) return null;
  const scale = Math.min(box.width / size.width, box.height / size.height);
  const width = size.width * scale;
  const height = size.height * scale;
  return {
    x: box.x + (box.width - width) / 2,
    y: box.y + (box.height - height) / 2,
    width,
    height,
  };
}

export class SlideLayouter {
  constructor(private readonly printer: Printer) {}

  place(slide: Slide, style: SlideStyle): readonly Placed[] {
    const palette = slidePalette(style, slide.layout);
    const boxes = slideBoxes[slide.layout];
    const parts: readonly SlidePart[] = ["title", "body", "side"];
    return parts.flatMap((part) => {
      const box = boxes[part];
      const text = part === "image" ? "" : slide[part];
      if (!box || !text.trim()) return [];
      const ink = palette[box.tone];
      return [
        part === "title"
          ? this.title(box, ink, text, titleFace(style))
          : this.body(part, box, ink, text, palette),
      ];
    });
  }

  private anchored(box: SlideBox, height: number) {
    const free = Math.max(0, box.height - height);
    return (
      box.y +
      (box.anchor === "bottom" ? free : box.anchor === "middle" ? free / 2 : 0)
    );
  }

  private title(
    box: SlideBox,
    ink: string,
    text: string,
    face: FontName,
  ): Placed {
    const inlines = readInline(text);
    let size: number = box.size;
    let height = 0;
    for (const step of FIT_STEPS) {
      size = box.size * step;
      height = this.printer
        .lines(inlines, box.width, { size, face, leading: TITLE_LEADING })
        .reduce((sum, line) => sum + line.up + line.down, 0);
      if (height <= box.height + 1) break;
    }
    const top = this.anchored(box, height);
    return { part: "title", box, ink, size, top, height, inlines, blocks: [] };
  }

  private body(
    part: SlidePart,
    box: SlideBox,
    ink: string,
    text: string,
    palette: SlidePalette,
  ): Placed {
    const { blocks } = readDocument(text);
    const { printer } = this;
    let size: number = box.size;
    let placed: { block: Block; top: number; height: number }[] = [];
    for (const step of FIT_STEPS) {
      size = box.size * step;
      const scale = size / SIZE;
      printer.look = {
        ...slideLook(palette, ink),
        tall: box.height / scale,
      };
      printer.y = 0;
      placed = blocks.map((block) => {
        const top = printer.y;
        printer.block(block, 0, box.width / scale, false);
        return { block, top: top * scale, height: (printer.y - top) * scale };
      });
      if (printer.y * scale <= box.height + 6 * scale) break;
    }
    const last = placed.at(-1);
    const height = last ? last.top + last.height - (6 * size) / SIZE : 0;
    const top = this.anchored(box, height);
    return { part, box, ink, size, top, height, inlines: [], blocks: placed };
  }
}
