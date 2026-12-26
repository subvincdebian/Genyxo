import { isBig, isLimit, readMath, type MathNode } from "./math-tree";
import type { FontName, PdfFonts } from "./pdf-fonts";

export type Box = Readonly<{
  width: number;
  up: number;
  down: number;
  draw: (x: number, y: number) => void;
}>;
type Look = Readonly<{ size: number; display: boolean; script?: boolean }>;

const AXIS = 0.25;
const STROKE = 0.045;
const RELATION = /^[=≠≈≡≤≥<>≪≫∼≃≅∝→←↔⇒⇐⇔↦∈∉∋⊂⊃⊆⊇∣⊥∥⟶⟹⟺:≜≐⟵]$/u;
const BINARY = /^[+−±∓×÷⋅·∗∘⊕⊗∪∩∧∨∖*⋆⊖⊙-]$/u;
const FENCES = /^[([{⟨|∣∥⌊⌈)\]}⟩⌋⌉‖]$/u;
const variants: Readonly<Record<string, FontName>> = {
  "double-struck": "ams",
  script: "script",
  fraktur: "fraktur",
  bold: "mathBold",
  "bold-italic": "mathBold",
  italic: "mathItalic",
  normal: "math",
};
const same: Readonly<Record<string, string>> = {
  "∣": "|",
  "‖": "∥",
  "∗": "∗",
};

export class PdfMath {
  constructor(private readonly fonts: PdfFonts) {}

  layout(tex: string, size: number, display: boolean): Box | null {
    const node = readMath(tex, display);
    return node ? this.node(node, { size: size * 1.12, display }) : null;
  }

  private empty(width = 0): Box {
    return { width, up: 0, down: 0, draw: () => undefined };
  }

  private glyphs(font: FontName, text: string, size: number): Box {
    const pieces = this.fonts.pieces(font, text, size);
    let up = 0;
    let down = 0;
    for (const piece of pieces)
      for (const char of piece.text) {
        const { top, bottom } = this.fonts.extent(piece.font, char, size);
        up = Math.max(up, top);
        down = Math.max(down, bottom);
      }
    return {
      width: pieces.reduce((sum, piece) => sum + piece.width, 0),
      up,
      down,
      draw: (x, y) => {
        let at = x;
        for (const piece of pieces) {
          this.fonts.draw(piece.font, piece.text, size, at, y);
          at += piece.width;
        }
      },
    };
  }

  private join(boxes: readonly Box[]): Box {
    return {
      width: boxes.reduce((sum, box) => sum + box.width, 0),
      up: Math.max(0, ...boxes.map((box) => box.up)),
      down: Math.max(0, ...boxes.map((box) => box.down)),
      draw: (x, y) => {
        let at = x;
        for (const box of boxes) {
          box.draw(at, y);
          at += box.width;
        }
      },
    };
  }

  private pad(box: Box, left: number, right: number): Box {
    return {
      ...box,
      width: box.width + left + right,
      draw: (x, y) => box.draw(x + left, y),
    };
  }

  private raise(box: Box, by: number): Box {
    return {
      width: box.width,
      up: Math.max(0, box.up + by),
      down: Math.max(0, box.down - by),
      draw: (x, y) => box.draw(x, y - by),
    };
  }

  private line(x: number, y: number, width: number, size: number) {
    this.fonts.doc
      .rect(x, y - (size * STROKE) / 2, width, size * STROKE)
      .fill();
  }

  private token(node: MathNode, look: Look): Box {
    const text = node.text.replace(/[\u2061-\u2064]/g, "");
    if (!text) return this.empty();
    const { size } = look;
    if (node.tag === "mtext") {
      const cyrillic = /[\u0250-\uffff]/u.test(text);
      return this.glyphs(
        cyrillic ? "regular" : "math",
        text,
        cyrillic ? size * 0.9 : size,
      );
    }
    if (isBig(node)) {
      const box = this.glyphs(look.display ? "size2" : "size1", text, size);
      return this.raise(box, (box.down - box.up) / 2 + size * AXIS);
    }
    const variant = node.attributes.mathvariant;
    const single = [...text].length === 1;
    const font =
      variants[variant ?? ""] ??
      (node.tag === "mi" && single ? "mathItalic" : "math");
    const mapped = same[text] ?? text;
    if (
      !this.fonts.has(font, [...mapped][0]) &&
      /[\u0400-\u04ff]/u.test(mapped)
    )
      return this.glyphs(
        node.tag === "mi" && single && !variant ? "italic" : "regular",
        mapped,
        size * 0.9,
      );
    return this.glyphs(font, mapped, size);
  }

  private delimiter(text: string, up: number, down: number, size: number): Box {
    if (!text) return this.empty(size * 0.12);
    const char = same[text] ?? text;
    const half = Math.max(up - size * AXIS, down + size * AXIS) * 0.95;
    const wanted = half * 2;
    let chosen: Box | null = null;
    for (const font of ["math", "size1", "size2", "size3", "size4"] as const) {
      if (!this.fonts.has(font, char)) continue;
      chosen = this.glyphs(font, char, size);
      if (chosen.up + chosen.down >= wanted) break;
    }
    if (!chosen) return this.glyphs("math", char, size);
    const glyph = chosen;
    const own = glyph.up + glyph.down;
    const stretch = Math.max(1, wanted / own);
    const top = (own * stretch) / 2 + size * AXIS;
    return {
      width: glyph.width,
      up: top,
      down: own * stretch - top,
      draw: (x, y) => {
        const { doc } = this.fonts;
        doc.save();
        doc.translate(x, y - top + glyph.up * stretch).scale(1, stretch);
        glyph.draw(0, 0);
        doc.restore();
      },
    };
  }

  private row(nodes: readonly MathNode[], look: Look): Box {
    const flat = nodes.filter(
      (node) => node.tag !== "mo" || node.text.replace(/[\u2061-\u2064]/g, ""),
    );
    const { size } = look;
    const fenced = (node: MathNode) =>
      node.tag === "mo" &&
      (node.attributes.fence === "true" ||
        node.attributes.stretchy === "true") &&
      FENCES.test(node.text);
    const inner = flat.map((node) =>
      fenced(node) ? null : this.node(node, look),
    );
    const up = Math.max(size * 0.7, ...inner.map((box) => box?.up ?? 0));
    const down = Math.max(size * 0.2, ...inner.map((box) => box?.down ?? 0));
    const boxes = flat.map((node, index) => {
      const box = inner[index] ?? this.delimiter(node.text, up, down, size);
      if (isBig(node)) return this.pad(box, size * 0.08, size * 0.16);
      if (isBig(node.children[0]))
        return this.pad(box, size * 0.08, size * 0.16);
      if (node.tag !== "mo") {
        const next = flat[index + 1];
        const named =
          node.tag === "mi" && [...node.text].length > 1 && next?.tag !== "mo";
        return named && next ? this.pad(box, 0, size * 0.17) : box;
      }
      if (node.attributes.separator === "true")
        return this.pad(box, 0, size * 0.17);
      const before = flat[index - 1];
      if (look.script) return box;
      if (RELATION.test(node.text) && node.attributes.fence !== "true")
        return this.pad(box, size * 0.27, size * 0.27);
      const unary =
        !before ||
        (before.tag === "mo" &&
          (RELATION.test(before.text) ||
            BINARY.test(before.text) ||
            /^[([{,]$/.test(before.text)));
      return BINARY.test(node.text) && !unary && index < flat.length - 1
        ? this.pad(box, size * 0.2, size * 0.2)
        : box;
    });
    return this.join(boxes);
  }

  private small(look: Look): Look {
    return { size: Math.max(5, look.size * 0.7), display: false, script: true };
  }

  private scripts(
    base: Box,
    sub: Box | null,
    sup: Box | null,
    size: number,
    slant = 0,
  ): Box {
    const drop = sub
      ? Math.max(size * 0.18, base.down + size * 0.02, sub.up - size * 0.4)
      : 0;
    const lift = sup
      ? Math.max(size * 0.38, base.up - size * 0.38, sup.down + size * 0.18)
      : 0;
    const gap = sub && sup ? sup.down - lift + sub.up - drop + size * 0.12 : 0;
    const low = drop + Math.max(0, gap);
    const width =
      base.width +
      Math.max((sub?.width ?? 0) - slant, (sup?.width ?? 0) + slant * 0.4) +
      size * 0.05;
    return {
      width,
      up: Math.max(base.up, sup ? sup.up + lift : 0),
      down: Math.max(base.down, sub ? sub.down + low : 0),
      draw: (x, y) => {
        base.draw(x, y);
        sub?.draw(x + base.width - slant, y + low);
        sup?.draw(x + base.width + size * 0.03 + slant * 0.4, y - lift);
      },
    };
  }

  private limits(
    base: Box,
    under: Box | null,
    over: Box | null,
    size: number,
  ): Box {
    const width = Math.max(base.width, under?.width ?? 0, over?.width ?? 0);
    const gap = size * 0.16;
    const low = under ? base.down + gap + under.up : 0;
    const high = over ? base.up + gap + over.down : 0;
    return {
      width,
      up: over ? high + over.up : base.up,
      down: under ? low + under.down : base.down,
      draw: (x, y) => {
        const place = (box: Box) => x + (width - box.width) / 2;
        base.draw(place(base), y);
        under?.draw(place(under), y + low);
        over?.draw(place(over), y - high);
      },
    };
  }

  private accent(base: Box, mark: string, below: boolean, size: number): Box {
    const gap = size * 0.12;
    const wide = /[‾―_ˉ⏞⏟→]|\u20d7/u.test(mark);
    const up = below ? base.up : base.up + gap * 1.6;
    if (/[⏞⏟]/u.test(mark) || !wide) {
      const glyph = this.glyphs("math", mark.normalize("NFC"), size);
      const lift = below
        ? -(base.down + gap + glyph.up)
        : Math.max(0, base.up - size * 0.44);
      return {
        width: base.width,
        up: below ? base.up : Math.max(base.up, glyph.up + lift),
        down: below ? base.down + gap + glyph.up + glyph.down : base.down,
        draw: (x, y) => {
          base.draw(x, y);
          glyph.draw(x + (base.width - glyph.width) / 2, y - lift);
        },
      };
    }
    return {
      width: base.width,
      up,
      down: below ? base.down + gap * 1.6 : base.down,
      draw: (x, y) => {
        base.draw(x, y);
        const at = below ? y + base.down + gap : y - base.up - gap;
        const width = Math.max(base.width, size * 0.4);
        const from = x + (base.width - width) / 2;
        this.line(from, at, width, size);
        if (/→|\u20d7/u.test(mark))
          this.fonts.doc
            .moveTo(from + width + size * 0.05, at)
            .lineTo(from + width - size * 0.14, at - size * 0.09)
            .lineTo(from + width - size * 0.14, at + size * 0.09)
            .fill();
      },
    };
  }

  private fraction(node: MathNode, look: Look): Box {
    const { size } = look;
    const inner = look.display
      ? { size, display: false }
      : this.small({ size: size * 1.1, display: false });
    const top = this.node(node.children[0], inner);
    const bottom = this.node(node.children[1], inner);
    const bare = node.attributes.linethickness?.startsWith("0") ?? false;
    const gap = size * (look.display ? 0.2 : 0.12);
    const width = Math.max(top.width, bottom.width) + size * 0.24;
    const high = size * AXIS + gap + top.down;
    const low = gap + bottom.up - size * AXIS;
    return {
      width: width + size * 0.12,
      up: high + top.up,
      down: low + bottom.down,
      draw: (x, y) => {
        const from = x + size * 0.06;
        top.draw(from + (width - top.width) / 2, y - high);
        bottom.draw(from + (width - bottom.width) / 2, y + low);
        if (!bare) this.line(from, y - size * AXIS, width, size);
      },
    };
  }

  private root(inner: Box, degree: Box | null, size: number): Box {
    const up = Math.max(inner.up, size * 0.7) + size * 0.16;
    const down = Math.max(inner.down, size * 0.08) + size * 0.04;
    const tall = up + down;
    const sign = size * 0.62;
    const shift = Math.max(0, (degree?.width ?? 0) - size * 0.28);
    return {
      width: shift + sign + inner.width + size * 0.14,
      up: Math.max(
        up + size * 0.05,
        degree ? degree.up + tall * 0.55 - down : 0,
      ),
      down,
      draw: (x, y) => {
        const { doc } = this.fonts;
        const from = x + shift;
        const top = y - up;
        const bottom = y + down;
        doc
          .save()
          .lineWidth(size * STROKE)
          .lineJoin("miter")
          .moveTo(from + size * 0.04, bottom - tall * 0.42)
          .lineTo(from + size * 0.16, bottom - tall * 0.48)
          .lineTo(from + size * 0.32, bottom)
          .lineTo(from + sign - size * 0.06, top)
          .lineTo(from + sign + inner.width + size * 0.08, top)
          .stroke()
          .restore();
        degree?.draw(x, bottom - tall * 0.55);
        inner.draw(from + sign, y);
      },
    };
  }

  private table(node: MathNode, look: Look): Box {
    const { size } = look;
    const cells = node.children.map((line) =>
      line.children.map((cell) =>
        this.row(cell.children, { size, display: false }),
      ),
    );
    const aligns = (node.attributes.columnalign ?? "").split(/\s+/);
    const tight = node.attributes.columnspacing?.startsWith("0") ?? false;
    const columns = Math.max(0, ...cells.map((line) => line.length));
    const widths = Array.from({ length: columns }, (_, column) =>
      Math.max(0, ...cells.map((line) => line[column]?.width ?? 0)),
    );
    const gap = tight ? 0 : size * 0.9;
    const lines = cells.map((line) => ({
      up: Math.max(size * 0.75, ...line.map((box) => box.up)),
      down: Math.max(size * 0.3, ...line.map((box) => box.down)),
    }));
    const space = size * 0.22;
    const tall =
      lines.reduce((sum, line) => sum + line.up + line.down, 0) +
      space * Math.max(0, lines.length - 1);
    const up = tall / 2 + size * AXIS;
    return {
      width:
        widths.reduce((sum, width) => sum + width, 0) +
        gap * Math.max(0, columns - 1),
      up,
      down: tall - up,
      draw: (x, y) => {
        let top = y - up;
        cells.forEach((line, index) => {
          let left = x;
          line.forEach((box, column) => {
            const align = aligns[column] || "center";
            const free = widths[column] - box.width;
            box.draw(
              left +
                (align === "left" ? 0 : align === "right" ? free : free / 2),
              top + lines[index].up,
            );
            left += widths[column] + gap;
          });
          top += lines[index].up + lines[index].down + space;
        });
      },
    };
  }

  private node(node: MathNode | undefined, look: Look): Box {
    if (!node) return this.empty();
    const { size } = look;
    const [first, second, third] = node.children;
    const small = this.small(look);
    switch (node.tag) {
      case "mi":
      case "mn":
      case "mo":
      case "mtext":
        return this.token(node, look);
      case "mspace": {
        const width = Number.parseFloat(node.attributes.width ?? "");
        return this.empty(
          Number.isFinite(width) ? Math.min(6, Math.max(0, width)) * size : 0,
        );
      }
      case "mfrac":
        return this.fraction(node, look);
      case "msqrt":
        return this.root(this.row(node.children, look), null, size);
      case "mroot":
        return this.root(
          this.node(first, look),
          this.node(second, { size: size * 0.6, display: false }),
          size,
        );
      case "msub":
      case "msup":
      case "msubsup":
        return this.scripts(
          this.node(first, look),
          node.tag === "msup" ? null : this.node(second, small),
          node.tag === "msup"
            ? this.node(second, small)
            : third
              ? this.node(third, small)
              : null,
          size,
          isBig(first) ? size * 0.3 : 0,
        );
      case "munder":
      case "mover":
      case "munderover": {
        const base = this.node(first, look);
        const mark = second?.tag === "mo" ? second.text : "";
        if (
          node.tag !== "munderover" &&
          mark &&
          (node.attributes.accent === "true" ||
            node.attributes.accentunder === "true" ||
            /[‾―_⏞⏟]/u.test(mark))
        )
          return this.accent(base, mark, node.tag === "munder", size);
        const under = node.tag === "mover" ? null : this.node(second, small);
        const over =
          node.tag === "mover"
            ? this.node(second, small)
            : third
              ? this.node(third, small)
              : null;
        return isLimit(first) && !look.display
          ? this.scripts(base, under, over, size)
          : this.limits(base, under, over, size);
      }
      case "mtable":
        return this.table(node, look);
      case "mphantom": {
        const box = this.row(node.children, look);
        return { ...box, draw: () => undefined };
      }
      default:
        return this.row(node.children, look);
    }
  }
}
