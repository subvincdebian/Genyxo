import PDFDocument from "pdfkit";
import {
  titleGroups,
  type Align,
  type Block,
  type Inline,
  type RenderInput,
  type TextStyle,
} from "./document-model";
import { pictureSize } from "./image-size";
import { PdfFonts, type FontName } from "./pdf-fonts";
import { PdfMath, type Box } from "./pdf-math";

const PAGE = { width: 595.28, height: 841.89 };
const MARGIN = { left: 71, right: 57, top: 62, bottom: 66 };
const WIDTH = PAGE.width - MARGIN.left - MARGIN.right;
const BOTTOM = PAGE.height - MARGIN.bottom;
const TALL = BOTTOM - MARGIN.top;
export const SIZE = 11;
const LEADING = 1.55;
const INK = "#16201c";
const MUTED = "#5f6e68";
const LINE = "#c5cfca";
const TINT = "#f3f6f4";
const LINK = "#0b6b4f";
const HEADINGS = [20, 15.5, 13, 11.5, 11, 11];

type Part = Readonly<{
  width: number;
  up: number;
  down: number;
  space: boolean;
  draw: (x: number, y: number) => void;
}>;
type Line = Readonly<{
  up: number;
  down: number;
  draw: (x: number, y: number) => void;
}>;

const faceOf = (style: TextStyle): FontName =>
  style.code
    ? "mono"
    : style.bold
      ? style.italic
        ? "boldItalic"
        : "bold"
      : style.italic
        ? "italic"
        : "regular";

export type Look = Readonly<{
  top: number;
  bottom: number;
  tall: number;
  ink: string;
  muted: string;
  line: string;
  tint: string;
  link: string;
  leading: number;
}>;
const paper: Look = {
  top: MARGIN.top,
  bottom: BOTTOM,
  tall: TALL,
  ink: INK,
  muted: MUTED,
  line: LINE,
  tint: TINT,
  link: LINK,
  leading: LEADING,
};

export class Printer {
  y: number;
  private readonly fonts: PdfFonts;
  private readonly math: PdfMath;

  constructor(
    private readonly doc: PDFKit.PDFDocument,
    private readonly pictures: ReadonlyMap<string, Buffer>,
    public look: Look = paper,
  ) {
    this.y = look.top;
    this.fonts = new PdfFonts(doc);
    this.math = new PdfMath(this.fonts);
  }

  private get atTop() {
    return this.y <= this.look.top + 0.5;
  }

  private turn() {
    if (!Number.isFinite(this.look.bottom)) return;
    this.doc.addPage();
    this.y = this.look.top;
  }

  private room(height: number) {
    if (this.y + height > this.look.bottom && !this.atTop) this.turn();
  }

  private gap(height: number) {
    if (!this.atTop) this.y += height;
  }

  private words(
    text: string,
    style: TextStyle,
    size: number,
    face?: FontName,
  ): Part[] {
    const scale = style.script ? 0.68 : style.code ? 0.98 : 1;
    const own = size * scale;
    const shift =
      style.script === "sup"
        ? -size * 0.36
        : style.script === "sub"
          ? size * 0.16
          : 0;
    const font = face && !style.code ? face : faceOf(style);
    const colour = style.link ? this.look.link : this.look.ink;
    return text
      .split(/([ \t\n]+)/)
      .filter(Boolean)
      .map((word) => {
        const space = !word.trim() && !word.includes("\u00a0");
        const pieces = this.fonts.pieces(font, space ? " " : word, own);
        const width = pieces.reduce((sum, piece) => sum + piece.width, 0);
        return {
          width,
          up: own * 0.78 - shift,
          down: own * 0.22 + shift,
          space,
          draw: (x, y) => {
            let at = x;
            this.doc.fillColor(colour);
            for (const piece of pieces) {
              if (!space)
                this.fonts.draw(piece.font, piece.text, own, at, y + shift);
              at += piece.width;
            }
            const rule = (dy: number) =>
              this.doc.rect(x, y + dy, width, own * 0.055).fill(colour);
            if (style.underline || style.link) rule(own * 0.14);
            if (style.strike) rule(-own * 0.27);
            if (style.link && !space)
              this.doc.link(x, y - own, width, own * 1.3, style.link);
          },
        };
      });
  }

  private split(
    part: string,
    style: TextStyle,
    size: number,
    width: number,
    face?: FontName,
  ) {
    const out: Part[] = [];
    let chunk = "";
    for (const char of part) {
      const next = this.words(chunk + char, style, size, face)[0];
      if (next && next.width > width && chunk) {
        out.push(...this.words(chunk, style, size, face));
        chunk = char;
      } else chunk += char;
    }
    out.push(...this.words(chunk, style, size, face));
    return out;
  }

  lines(
    inlines: readonly Inline[],
    width: number,
    options: Readonly<{
      size?: number;
      align?: Align;
      bold?: boolean;
      face?: FontName;
      leading?: number;
    }> = {},
  ): Line[] {
    const { size = SIZE, align = "left", bold = false, face } = options;
    const { leading = this.look.leading } = options;
    const rows: Part[][] = [[]];
    let used = 0;
    const put = (part: Part) => {
      const row = rows[rows.length - 1];
      if (part.space && !row.length) return;
      if (!part.space && used + part.width > width + 0.01 && row.length) {
        const glued: Part[] = [];
        while (row.length && !row[row.length - 1].space)
          glued.unshift(row.pop() as Part);
        const moved = glued.reduce((sum, item) => sum + item.width, 0);
        if (row.length && moved + part.width <= width) {
          rows.push([...glued, part]);
          used = moved + part.width;
        } else {
          row.push(...glued);
          rows.push([part]);
          used = part.width;
        }
        return;
      }
      row.push(part);
      used += part.width;
    };
    for (const node of inlines) {
      if (node.kind === "break") {
        rows.push([]);
        used = 0;
        continue;
      }
      if (node.kind === "math") {
        const box = this.math.layout(node.tex, size, false);
        if (box) put({ ...this.fit(box, width), space: false });
        else this.words(node.tex, { code: true }, size).forEach(put);
        continue;
      }
      const style = bold ? { ...node.style, bold: true } : node.style;
      for (const word of node.text.split(/([ \t\n]+)/).filter(Boolean)) {
        const [part] = this.words(word, style, size, face);
        if (part.width > width)
          this.split(word, style, size, width, face).forEach(put);
        else put(part);
      }
    }
    return rows.map((row) => {
      while (row.at(-1)?.space) row.pop();
      const full = row.reduce((sum, part) => sum + part.width, 0);
      const extra = (size * (leading - 1)) / 2;
      const left =
        align === "center"
          ? (width - full) / 2
          : align === "right"
            ? width - full
            : 0;
      return {
        up: Math.max(size * 0.78, ...row.map((part) => part.up)) + extra,
        down: Math.max(size * 0.22, ...row.map((part) => part.down)) + extra,
        draw: (x, y) => {
          let at = x + left;
          for (const part of row) {
            part.draw(at, y);
            at += part.width;
          }
        },
      };
    });
  }

  private fit(box: Box, width: number): Box {
    if (box.width <= width) return box;
    const scale = width / box.width;
    return {
      width,
      up: box.up * scale,
      down: box.down * scale,
      draw: (x, y) => {
        this.doc.save();
        this.doc.translate(x, y).scale(scale);
        box.draw(0, 0);
        this.doc.restore();
      },
    };
  }

  print(
    lines: readonly Line[],
    x: number,
    each?: (top: number, height: number) => void,
  ) {
    lines.forEach((line, index) => {
      const height = line.up + line.down;
      const lonely = index === 0 && lines.length > 1;
      this.room(lonely ? height + lines[1].up + lines[1].down : height);
      each?.(this.y, height);
      this.doc.fillColor(this.look.ink);
      line.draw(x, this.y + line.up);
      this.y += height;
    });
  }

  document(blocks: readonly Block[]) {
    const starts = titleGroups(blocks);
    if (!starts.length) return this.blocks(blocks, MARGIN.left, WIDTH);
    const end = blocks.findIndex((block) => block.kind === "page");
    const page = blocks.slice(0, end);
    const used = page.reduce((sum, block) => {
      if (block.kind !== "text" && block.kind !== "heading") return sum;
      const heading = block.kind === "heading";
      const size = heading ? HEADINGS[Math.min(6, block.level) - 1] : SIZE;
      const lines = this.lines(block.inlines, WIDTH, { size, bold: heading });
      return lines.reduce(
        (tall, line) => tall + line.up + line.down,
        sum + (heading ? size * 1.2 : 6),
      );
    }, 0);
    const last = page.at(-1);
    const parts =
      starts.length +
      (last?.kind === "text" && last.align === "center" ? 0 : 1);
    const free = Math.max(0, this.look.tall - used - 24) / parts;
    page.forEach((block, index) => {
      if (starts.includes(index)) this.y += free;
      this.block(block, MARGIN.left, WIDTH, false);
    });
    this.blocks(blocks.slice(end), MARGIN.left, WIDTH);
  }

  blocks(blocks: readonly Block[], x: number, width: number, side?: number) {
    blocks.forEach((block, index) => {
      const from = this.y;
      const page = this.doc.bufferedPageRange().count;
      this.block(block, x, width, index === blocks.length - 1, side);
      if (side !== undefined && this.doc.bufferedPageRange().count === page)
        this.doc
          .rect(side, from, 2, Math.max(0, this.y - from))
          .fill(this.look.line);
    });
  }

  block(block: Block, x: number, width: number, last: boolean, side?: number) {
    const after = last && side !== undefined ? 0 : 6;
    switch (block.kind) {
      case "page":
        if (!this.atTop) this.turn();
        return;
      case "rule":
        this.gap(8);
        this.room(10);
        this.doc.rect(x, this.y, width, 0.7).fill(this.look.line);
        this.y += 10;
        return;
      case "heading": {
        const size = HEADINGS[Math.min(6, block.level) - 1];
        const lines = this.lines(block.inlines, width, {
          size,
          align: block.align,
          bold: true,
        });
        this.gap(size * (block.level === 1 ? 0.7 : 0.9));
        this.room(
          lines.reduce((sum, line) => sum + line.up + line.down, 0) +
            SIZE * this.look.leading * 2.4,
        );
        this.print(lines, x);
        this.y += size * 0.3;
        return;
      }
      case "text":
        this.print(this.lines(block.inlines, width, { align: block.align }), x);
        this.y += after;
        return;
      case "math": {
        const box = this.math.layout(block.tex, SIZE, true);
        if (!box) {
          this.print(
            this.lines(
              [{ kind: "text", text: block.tex, style: { code: true } }],
              width,
              { align: "center" },
            ),
            x,
          );
          return;
        }
        const formula = this.fit(box, width);
        this.gap(4);
        this.room(formula.up + formula.down + 6);
        this.doc.fillColor(this.look.ink).strokeColor(this.look.ink);
        formula.draw(x + (width - formula.width) / 2, this.y + formula.up);
        this.y += formula.up + formula.down + 10;
        return;
      }
      case "code":
        this.code(block.text, x, width);
        return;
      case "quote":
        this.gap(2);
        this.blocks(block.blocks, x + 14, width - 14, x);
        this.y += 6;
        return;
      case "image":
        this.picture(block.url, block.alt, x, width);
        return;
      case "table":
        this.table(block, x, width);
        return;
      case "list":
        this.list(block, x, width);
        this.y += after / 2;
    }
  }

  private list(
    block: Extract<Block, { kind: "list" }>,
    x: number,
    width: number,
  ) {
    const last = `${block.start + block.items.length - 1}.`;
    const inset = block.ordered
      ? Math.max(20, this.fonts.width("regular", last, SIZE) + 7)
      : 16;
    block.items.forEach((item, index) => {
      this.room(SIZE * this.look.leading);
      const base = this.y + SIZE * (0.78 + (this.look.leading - 1) / 2);
      const { doc } = this;
      if (item.checked !== null) {
        doc
          .roundedRect(x + 1, base - 8.2, 9, 9, 2)
          .lineWidth(0.9)
          .stroke(this.look.muted);
        if (item.checked)
          doc
            .moveTo(x + 3, base - 3.6)
            .lineTo(x + 5, base - 1.6)
            .lineTo(x + 8.4, base - 6)
            .lineWidth(1.2)
            .stroke(this.look.link);
      } else if (block.ordered) {
        doc.fillColor(this.look.ink);
        this.fonts.draw("regular", `${block.start + index}.`, SIZE, x, base);
      } else doc.circle(x + 5, base - SIZE * 0.27, 1.7).fill(this.look.ink);
      const before = this.y;
      this.blocks(item.blocks, x + inset, width - inset);
      if (this.y === before) this.y += SIZE * this.look.leading;
      if (this.y > before && item.blocks.at(-1)?.kind === "text") this.y -= 3;
    });
  }

  private code(text: string, x: number, width: number) {
    const size = 9;
    const step = this.fonts.width("mono", "0", size);
    const fit = Math.max(8, Math.floor((width - 20) / step));
    const rows = text.split("\n").flatMap((line) => {
      const chars = [...line];
      const parts: string[][] = [];
      do parts.push(chars.splice(0, fit));
      while (chars.length);
      return parts;
    });
    const height = size * 1.5;
    this.gap(2);
    this.room(Math.min(3, rows.length) * height + 14);
    const top = (first: boolean) => {
      if (first) {
        this.doc.rect(x, this.y, width, 7).fill(this.look.tint);
        this.y += 7;
      }
    };
    top(true);
    rows.forEach((row) => {
      if (this.y + height > this.look.bottom) this.turn();
      this.doc.rect(x, this.y - 0.2, width, height + 0.4).fill(this.look.tint);
      this.doc.fillColor(this.look.ink);
      row.forEach((char, index) => {
        if (!char.trim()) return;
        const [piece] = this.fonts.pieces("mono", char, size);
        if (!piece) return;
        const own = piece.font === "mono" ? size : size * 0.92;
        const wide = this.fonts.width(piece.font, piece.text, own);
        const squeeze = Math.min(1, step / wide);
        this.fonts.draw(
          piece.font,
          piece.text,
          own * squeeze,
          x + 10 + index * step + (step - wide * squeeze) / 2,
          this.y + size * 1.08,
        );
      });
      this.y += height;
    });
    top(true);
    this.y += 8;
  }

  private picture(url: string, alt: string, x: number, width: number) {
    const data = this.pictures.get(url);
    const size = data && pictureSize(data);
    if (data && size?.width && size.height) {
      const scale = Math.min(
        0.75,
        width / size.width,
        (this.look.tall * 0.8) / size.height,
      );
      const wide = size.width * scale;
      const tall = size.height * scale;
      this.gap(4);
      this.room(tall + (alt ? 20 : 0));
      try {
        this.doc.image(data, x + (width - wide) / 2, this.y, {
          width: wide,
          height: tall,
        });
        this.y += tall + 6;
        return;
      } catch {
        this.y += 0;
      }
    }
    if (alt)
      this.print(
        this.lines(
          [{ kind: "text", text: `[${alt}]`, style: { italic: true } }],
          width,
          { align: "center" },
        ),
        x,
      );
  }

  private columns(
    rows: readonly (readonly (readonly Inline[])[])[],
    width: number,
  ) {
    const count = Math.max(1, rows[0]?.length ?? 0);
    const need = Array.from({ length: count }, () => ({ least: 24, most: 24 }));
    for (const row of rows)
      row.forEach((cell, column) => {
        let total = 0;
        let word = 0;
        for (const node of cell) {
          if (node.kind === "math") {
            const box = this.math.layout(node.tex, 9.5, false);
            total += box?.width ?? 0;
            word = Math.max(word, box?.width ?? 0);
          } else if (node.kind === "text")
            for (const part of this.words(node.text, node.style, 9.5)) {
              total += part.width;
              word = Math.max(word, part.width);
            }
        }
        need[column].least = Math.max(
          need[column].least,
          Math.min(word, width * 0.5) + 14,
        );
        need[column].most = Math.max(need[column].most, total + 14);
      });
    const least = need.reduce((sum, item) => sum + item.least, 0);
    if (least >= width) return need.map((item) => (item.least / least) * width);
    const spare = need.reduce(
      (sum, item) => sum + Math.max(1, Math.sqrt(item.most - item.least + 1)),
      0,
    );
    return need.map(
      (item) =>
        item.least +
        ((width - least) * Math.max(1, Math.sqrt(item.most - item.least + 1))) /
          spare,
    );
  }

  private table(
    block: Extract<Block, { kind: "table" }>,
    x: number,
    width: number,
  ) {
    const widths = this.columns(block.rows, width);
    const rows = block.rows.map((row, index) =>
      row.map((cell, column) =>
        this.lines(cell, widths[column] - 14, {
          size: 9.5,
          align: index ? block.align[column] : "center",
          bold: index === 0,
        }),
      ),
    );
    const height = (lines: readonly Line[]) =>
      lines.reduce((sum, line) => sum + line.up + line.down, 0);
    const tall = (row: readonly (readonly Line[])[]) =>
      Math.max(...row.map(height)) + 6;
    const paint = (row: readonly (readonly Line[])[], head: boolean) => {
      const rowHeight = tall(row);
      let left = x;
      row.forEach((lines, column) => {
        const cell = widths[column];
        if (head)
          this.doc.rect(left, this.y, cell, rowHeight).fill(this.look.tint);
        this.doc
          .rect(left, this.y, cell, rowHeight)
          .lineWidth(0.6)
          .stroke(this.look.line);
        let at = this.y + (rowHeight - height(lines)) / 2;
        for (const line of lines) {
          this.doc.fillColor(this.look.ink);
          line.draw(left + 7, at + line.up);
          at += line.up + line.down;
        }
        left += cell;
      });
      this.y += rowHeight;
    };
    this.gap(4);
    const [head] = rows;
    if (!head) return;
    const headed = tall(head) < this.look.tall / 3;
    this.room(
      tall(head) + (rows[1] ? Math.min(tall(rows[1]), this.look.tall / 2) : 0),
    );
    rows.forEach((row, index) => {
      let rest = row.map((lines) => [...lines]);
      const fresh = () => {
        this.turn();
        if (index && headed) paint(head, true);
      };
      if (this.y + tall(rest) > this.look.bottom && !this.atTop) fresh();
      while (this.y + tall(rest) > this.look.bottom) {
        const space = this.look.bottom - this.y - 6;
        const part = rest.map((lines) => {
          let used = 0;
          const taken = lines.findIndex((line) => {
            used += line.up + line.down;
            return used > space;
          });
          return lines.splice(0, taken < 0 ? lines.length : taken);
        });
        if (part.every((lines) => !lines.length)) {
          rest = rest.map((lines) => lines.slice(1));
          continue;
        }
        paint(part, index === 0);
        if (rest.every((lines) => !lines.length)) return;
        fresh();
      }
      paint(rest, index === 0);
    });
    this.y += 10;
  }

  numbers() {
    const { start, count } = this.doc.bufferedPageRange();
    for (let page = start + 1; page < start + count; page += 1) {
      this.doc.switchToPage(page);
      const text = String(page + 1);
      this.doc.fillColor(MUTED);
      this.fonts.draw(
        "regular",
        text,
        9,
        (PAGE.width - this.fonts.width("regular", text, 9)) / 2,
        PAGE.height - 34,
      );
    }
  }
}

export function renderPdf(input: RenderInput): Promise<Buffer> {
  const doc = new PDFDocument({
    size: "A4",
    margin: 0,
    bufferPages: true,
    info: { Title: input.title, Creator: "Genyxo", Producer: "Genyxo" },
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  const printer = new Printer(doc, input.pictures);
  printer.document(input.blocks);
  printer.numbers();
  doc.end();
  return done;
}
