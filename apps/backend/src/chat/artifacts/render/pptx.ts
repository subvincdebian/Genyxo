import {
  pageNumberBox,
  SLIDE_HEIGHT,
  SLIDE_WIDTH,
  slideBoxes,
  slidePalette,
  type Deck,
  type Slide,
  type SlidePalette,
} from "@genyxo/contracts";
import {
  textOf,
  type Align,
  type Block,
  type Inline,
  type TextStyle,
} from "./document-model";
import { escapeXml, wordMath } from "./docx-math";
import { pictureSize } from "./image-size";
import { readMath } from "./math-tree";
import { imageFrame, type Frame, type Placed } from "./slides-layout";
import { slideLayouter } from "./slides-pdf";
import { zip, type ZipEntry } from "./zip";

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const RELATION =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NAMESPACES = `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${RELATION}" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"`;
const EMU = 9_525;
const FONT = "Arial";
const MONO = "Consolas";
const HEADINGS = [20, 15.5, 13, 11.5, 11, 11];
const GROUP =
  '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
const COLOURS =
  '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';

type Relation = Readonly<{ type: string; target: string; external?: boolean }>;
type Type = Readonly<{ size: number; ink: string; bold?: boolean }>;
type Place = Readonly<{ left: number; hang?: number; mark?: string }>;

const emu = (value: number) => Math.round(value * EMU);
const hex = (colour: string) => colour.slice(1).toUpperCase();
const solid = (colour: string) =>
  `<a:solidFill><a:srgbClr val="${hex(colour)}"/></a:solidFill>`;
const typeface = (name: string) =>
  `<a:latin typeface="${name}"/><a:ea typeface="${name}"/><a:cs typeface="${name}"/>`;
const points = (size: number) => Math.max(100, Math.round(size * 75));
const spot = ({ x, y, width, height }: Frame, tag = "a") =>
  `<${tag}:xfrm><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(width)}" cy="${emu(height)}"/></${tag}:xfrm>`;
const relationships = (items: readonly Relation[]) =>
  `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items
    .map(
      ({ type, target, external }, index) =>
        `<Relationship Id="rId${index + 1}" Type="${type.startsWith("http") ? type : `${RELATION}/${type}`}" Target="${escapeXml(target)}"${external ? ' TargetMode="External"' : ""}/>`,
    )
    .join("")}</Relationships>`;

class SlideWriter {
  readonly relations: Relation[] = [
    { type: "slideLayout", target: "../slideLayouts/slideLayout1.xml" },
  ];
  private shapes = "";
  private id = 1;

  constructor(
    private readonly palette: SlidePalette,
    private readonly pictures: ReadonlyMap<string, Buffer>,
    private readonly media: Map<string, string>,
  ) {}

  relate(relation: Relation) {
    const known = this.relations.findIndex(
      (item) => item.type === relation.type && item.target === relation.target,
    );
    return `rId${known < 0 ? this.relations.push(relation) : known + 1}`;
  }

  private properties(tag: string, style: TextStyle, type: Type, math = false) {
    const link =
      style.link &&
      `<a:hlinkClick r:id="${this.relate({ type: "hyperlink", target: style.link, external: true })}"/>`;
    const facts = [
      `sz="${points(type.size)}"`,
      style.bold || type.bold ? 'b="1"' : 'b="0"',
      style.italic || math ? 'i="1"' : "",
      style.underline || style.link ? 'u="sng"' : "",
      style.strike ? 'strike="sngStrike"' : "",
      style.script === "sup" ? 'baseline="30000"' : "",
      style.script === "sub" ? 'baseline="-25000"' : "",
      'dirty="0"',
    ].filter(Boolean);
    return `<a:${tag} lang="en-US" ${facts.join(" ")}>${solid(style.link ? this.palette.accent : type.ink)}${typeface(math ? "Cambria Math" : style.code ? MONO : FONT)}${link || ""}</a:${tag}>`;
  }

  private run(text: string, style: TextStyle, type: Type) {
    const safe = text.replace(/[^\P{Cc}\t\n\r]/gu, "");
    return safe
      ? `<a:r>${this.properties("rPr", style, type)}<a:t>${escapeXml(safe)}</a:t></a:r>`
      : "";
  }

  private formula(tex: string, type: Type, display: boolean, plain: boolean) {
    const tree = plain ? null : readMath(tex, display);
    if (!tree) return this.run(tex, { code: true }, type);
    const math = wordMath(tree, display)
      .replace(/<w:rPr>.*?<\/w:rPr>/g, "")
      .replace(
        /<m:t(?=[ >])/g,
        `${this.properties("rPr", {}, type, true)}<m:t`,
      );
    return `<a14:m xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main">${math}</a14:m>`;
  }

  private inlines(
    nodes: readonly Inline[],
    type: Type,
    plain: boolean,
  ): string {
    return nodes
      .map((node) =>
        node.kind === "break"
          ? "<a:br/>"
          : node.kind === "math"
            ? this.formula(node.tex, type, false, plain)
            : this.run(node.text, node.style, type),
      )
      .join("");
  }

  private paragraph(
    content: string,
    type: Type,
    options: Readonly<{
      align?: Align;
      place?: Place;
      before?: number;
      after?: number;
      spacing?: number;
    }> = {},
  ) {
    const { align = "left", place, before = 0, after = 0 } = options;
    const algn = { left: "l", center: "ctr", right: "r" }[align];
    const left = emu(place?.left ?? 0);
    const hang = emu(place?.hang ?? 0);
    return `<a:p><a:pPr marL="${left}" indent="${-hang}" algn="${algn}"><a:lnSpc><a:spcPct val="${options.spacing ?? 118_000}"/></a:lnSpc><a:spcBef><a:spcPts val="${Math.round(before * 75)}"/></a:spcBef><a:spcAft><a:spcPts val="${Math.round(after * 75)}"/></a:spcAft>${place?.mark ?? "<a:buNone/>"}</a:pPr>${content}${this.properties("endParaRPr", {}, type)}</a:p>`;
  }

  private text(
    blocks: readonly Block[],
    type: Type,
    plain: boolean,
    place: Place = { left: 0 },
  ): string {
    const unit = type.size / 11;
    let first = place.mark ? place : null;
    const next = (): Place => {
      const own = first ?? { left: place.left };
      first = null;
      return own;
    };
    const rows = blocks.map((block) => {
      const after = 6 * unit;
      switch (block.kind) {
        case "heading": {
          const size = HEADINGS[Math.min(6, block.level) - 1] * unit;
          const own = { ...type, size, bold: true };
          return this.paragraph(this.inlines(block.inlines, own, plain), own, {
            align: block.align,
            place: next(),
            before: size * 0.4,
            after: size * 0.3,
          });
        }
        case "text":
          return this.paragraph(
            this.inlines(block.inlines, type, plain),
            type,
            { align: block.align, place: next(), after },
          );
        case "math":
          return this.paragraph(
            this.formula(block.tex, type, true, plain),
            type,
            { align: "center", place: next(), after },
          );
        case "code": {
          const own = { ...type, size: type.size * 0.82 };
          return block.text
            .split("\n")
            .map((line) =>
              this.paragraph(this.run(line, { code: true }, own), own, {
                place: next(),
              }),
            )
            .join("");
        }
        case "quote":
          return this.text(
            block.blocks,
            { ...type, ink: this.palette.muted },
            plain,
            { left: place.left + 14 * unit },
          );
        case "list": {
          const inset = (block.ordered ? 22 : 16) * unit;
          return block.items
            .map((item, index) => {
              const colour = `<a:buClr><a:srgbClr val="${hex(this.palette.accent)}"/></a:buClr>`;
              const char = (value: string) =>
                `${colour}<a:buFont typeface="${FONT}"/><a:buChar char="${value}"/>`;
              const mark =
                item.checked !== null
                  ? `${colour}<a:buFont typeface="Segoe UI Symbol"/><a:buChar char="${item.checked ? "☑" : "☐"}"/>`
                  : block.ordered
                    ? `${colour}<a:buFont typeface="+mj-lt"/><a:buAutoNum type="arabicPeriod" startAt="${Math.min(32_767, Math.max(1, block.start + index))}"/>`
                    : char("•");
              const inner = {
                left: place.left + inset,
                hang: inset,
                mark,
              };
              return item.blocks.length
                ? this.text(item.blocks, type, plain, inner)
                : this.paragraph("", type, { place: inner });
            })
            .join("");
        }
        case "table":
          return block.rows
            .map((row) =>
              this.paragraph(
                this.run(row.map(textOf).join("  ·  "), {}, type),
                type,
                { place: next(), after },
              ),
            )
            .join("");
        case "image":
          return block.alt
            ? this.paragraph(
                this.run(`[${block.alt}]`, { italic: true }, type),
                type,
                { place: next(), after },
              )
            : "";
        default:
          return "";
      }
    });
    return rows.join("");
  }

  private shape(
    name: string,
    frame: Frame,
    anchor: "t" | "ctr" | "b",
    write: (plain: boolean) => string,
    placeholder = "",
  ) {
    this.id += 1;
    const { id } = this;
    const own = (plain: boolean) =>
      `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name} ${id}"/><p:cNvSpPr${placeholder ? '><a:spLocks noGrp="1"/></p:cNvSpPr>' : ' txBox="1"/>'}<p:nvPr>${placeholder}</p:nvPr></p:nvSpPr><p:spPr>${spot(frame)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="${anchor}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${write(plain) || "<a:p/>"}</p:txBody></p:sp>`;
    const rich = own(false);
    this.shapes += rich.includes("<a14:m")
      ? `<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main" Requires="a14">${rich}</mc:Choice><mc:Fallback>${own(true)}</mc:Fallback></mc:AlternateContent>`
      : rich;
  }

  picture(url: string, alt: string, frame: Frame) {
    const data = this.pictures.get(url);
    const size = data && pictureSize(data);
    if (!size) return;
    let name = this.media.get(url);
    if (!name) {
      name = `image${this.media.size + 1}.${size.type}`;
      this.media.set(url, name);
    }
    this.id += 1;
    const link = this.relate({ type: "image", target: `../media/${name}` });
    this.shapes += `<p:pic><p:nvPicPr><p:cNvPr id="${this.id}" name="Picture ${this.id}" descr="${escapeXml(alt)}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${link}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${spot(frame)}<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 2000"/></a:avLst></a:prstGeom></p:spPr></p:pic>`;
  }

  private table(
    block: Extract<Block, { kind: "table" }>,
    type: Type,
    frame: Frame,
  ) {
    this.id += 1;
    const columns = Math.max(1, block.align.length);
    const weights = Array.from({ length: columns }, (_, column) =>
      Math.sqrt(
        Math.max(
          4,
          ...block.rows.map((row) => textOf(row[column] ?? []).length),
        ),
      ),
    );
    const whole = weights.reduce((sum, item) => sum + item, 0);
    const own = { ...type, size: (type.size * 9.5) / 11 };
    const pad = emu((7 * type.size) / 11);
    const side = (name: string, shown: boolean) =>
      shown
        ? `<a:${name} w="9525">${solid(this.palette.line)}</a:${name}>`
        : `<a:${name} w="0"><a:noFill/></a:${name}>`;
    const rows = block.rows
      .map(
        (row, index) =>
          `<a:tr h="${emu(frame.height / block.rows.length)}">${row
            .slice(0, columns)
            .map((cell, column) => {
              const text = { ...own, bold: index === 0 };
              return `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${this.paragraph(
                this.inlines(cell, text, true),
                text,
                {
                  align: index ? block.align[column] : "center",
                  spacing: 100_000,
                },
              )}</a:txBody><a:tcPr marL="${pad}" marR="${pad}" marT="${Math.round(pad / 2)}" marB="${Math.round(pad / 2)}" anchor="ctr">${["lnL", "lnR", "lnT", "lnB"].map((name) => side(name, true)).join("")}${index ? "<a:noFill/>" : solid(this.palette.tint)}</a:tcPr></a:tc>`;
            })
            .join("")}</a:tr>`,
      )
      .join("");
    this.shapes += `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${this.id}" name="Table ${this.id}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>${spot(frame, "p")}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>${weights
      .map(
        (weight) => `<a:gridCol w="${emu((frame.width * weight) / whole)}"/>`,
      )
      .join(
        "",
      )}</a:tblGrid>${rows}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
  }

  part(placed: Placed, bold: boolean) {
    const { box, ink, size } = placed;
    const anchor = { top: "t", middle: "ctr", bottom: "b" } as const;
    if (placed.part === "title") {
      this.shape(
        "Title",
        box,
        anchor[box.anchor],
        (plain) => {
          const type = { size, ink, bold };
          return this.paragraph(
            this.inlines(placed.inlines, type, plain),
            type,
            { spacing: 95_000 },
          );
        },
        '<p:ph type="title"/>',
      );
      return;
    }
    const type = { size, ink };
    const solo = ({ kind }: Block) => kind === "table" || kind === "image";
    if (!placed.blocks.some(({ block }) => solo(block))) {
      const all = placed.blocks.map(({ block }) => block);
      this.shape("Text", box, anchor[box.anchor], (plain) =>
        this.text(all, type, plain),
      );
      return;
    }
    let group: Placed["blocks"][number][] = [];
    const flush = () => {
      const [first] = group;
      const last = group.at(-1);
      if (first && last) {
        const own = group.map(({ block }) => block);
        this.shape(
          "Text",
          {
            ...box,
            y: placed.top + first.top,
            height: last.top + last.height - first.top,
          },
          "t",
          (plain) => this.text(own, type, plain),
        );
      }
      group = [];
    };
    for (const item of placed.blocks) {
      if (!solo(item.block)) {
        group.push(item);
        continue;
      }
      flush();
      const frame = {
        ...box,
        y: placed.top + item.top,
        height: Math.max(8, item.height - (10 * size) / 11),
      };
      if (item.block.kind === "table") this.table(item.block, type, frame);
      if (item.block.kind === "image") {
        const data = this.pictures.get(item.block.url);
        const place = data && imageFrame({ ...box, ...frame }, data);
        if (place) this.picture(item.block.url, item.block.alt, place);
      }
    }
    flush();
  }

  number() {
    const type = { size: pageNumberBox.size, ink: this.palette.muted };
    this.shape("Slide Number", pageNumberBox, "t", () => {
      const run = this.properties("rPr", {}, type);
      return `<a:p><a:pPr algn="r"/><a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum">${run}<a:t>‹#›</a:t></a:fld></a:p>`;
    });
  }

  xml() {
    return `${HEAD}<p:sld ${NAMESPACES}><p:cSld><p:bg><p:bgPr>${solid(this.palette.background)}<a:effectLst/></p:bgPr></p:bg><p:spTree>${GROUP}${this.shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
  }
}

function theme({ style }: Deck): string {
  const { ink, background, accent } = style;
  const palette = slidePalette(style, "text");
  const colour = (name: string, value: string) =>
    `<a:${name}><a:srgbClr val="${hex(value)}"/></a:${name}>`;
  const face = `${`<a:latin typeface="${FONT}"/>`}<a:ea typeface=""/><a:cs typeface=""/>`;
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const line = `<a:ln w="9525">${fill}</a:ln>`;
  const effect = "<a:effectStyle><a:effectLst/></a:effectStyle>";
  return `${HEAD}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Genyxo"><a:themeElements><a:clrScheme name="Genyxo">${[
    colour("dk1", ink),
    colour("lt1", background),
    colour("dk2", palette.muted),
    colour("lt2", palette.tint),
    ...[1, 2, 3, 4, 5, 6].map((index) => colour(`accent${index}`, accent)),
    colour("hlink", accent),
    colour("folHlink", accent),
  ].join(
    "",
  )}</a:clrScheme><a:fontScheme name="Genyxo"><a:majorFont>${face}</a:majorFont><a:minorFont>${face}</a:minorFont></a:fontScheme><a:fmtScheme name="Genyxo"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${line.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${effect.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
}

const notesXml = (notes: string) =>
  `${HEAD}<p:notes ${NAMESPACES}><p:cSld><p:spTree>${GROUP}<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${notes
    .split("\n")
    .map(
      (line) =>
        `<a:p><a:r><a:rPr lang="en-US" dirty="0"/><a:t>${escapeXml(line)}</a:t></a:r></a:p>`,
    )
    .join(
      "",
    )}</p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`;

const NOTES_MASTER = `${HEAD}<p:notesMaster ${NAMESPACES}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>${GROUP}<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg" idx="2"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="685800" y="1143000"/><a:ext cx="5486400" cy="3086100"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" sz="quarter" idx="3"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="685800" y="4400550"/><a:ext cx="5486400" cy="3600450"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-US"/></a:p></p:txBody></p:sp></p:spTree></p:cSld>${COLOURS}<p:notesStyle><a:lvl1pPr><a:defRPr sz="1200"><a:solidFill><a:srgbClr val="1A1A1A"/></a:solidFill></a:defRPr></a:lvl1pPr></p:notesStyle></p:notesMaster>`;

export function renderPptx(
  title: string,
  deck: Deck,
  pictures: ReadonlyMap<string, Buffer>,
): Buffer {
  const { style } = deck;
  const layouter = slideLayouter(pictures);
  const media = new Map<string, string>();
  const slides: readonly Slide[] = deck.slides.length
    ? deck.slides
    : [
        {
          layout: "blank",
          title: "",
          body: "",
          side: "",
          image: null,
          notes: "",
        },
      ];
  const entries: ZipEntry[] = [];
  const noted = slides.some(({ notes }) => notes);
  const heading = slideBoxes.text.title;
  slides.forEach((slide, index) => {
    const writer = new SlideWriter(
      slidePalette(style, slide.layout),
      pictures,
      media,
    );
    for (const placed of layouter.place(slide, style))
      writer.part(placed, style.weight !== "light");
    const frame = slideBoxes[slide.layout].image;
    const data = slide.image && pictures.get(slide.image.url);
    const place = frame && data && imageFrame(frame, data);
    if (slide.image && place)
      writer.picture(slide.image.url, slide.image.alt, place);
    if (index && slide.layout !== "section") writer.number();
    const number = index + 1;
    if (slide.notes) {
      writer.relate({
        type: "notesSlide",
        target: `../notesSlides/notesSlide${number}.xml`,
      });
      entries.push(
        {
          name: `ppt/notesSlides/notesSlide${number}.xml`,
          data: notesXml(slide.notes),
        },
        {
          name: `ppt/notesSlides/_rels/notesSlide${number}.xml.rels`,
          data: relationships([
            { type: "notesMaster", target: "../notesMasters/notesMaster1.xml" },
            { type: "slide", target: `../slides/slide${number}.xml` },
          ]),
        },
      );
    }
    entries.push(
      { name: `ppt/slides/slide${number}.xml`, data: writer.xml() },
      {
        name: `ppt/slides/_rels/slide${number}.xml.rels`,
        data: relationships(writer.relations),
      },
    );
  });
  for (const [url, name] of media)
    entries.push({
      name: `ppt/media/${name}`,
      data: pictures.get(url) ?? "",
    });
  const placeholder = `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr>${heading ? spot(heading) : ""}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr lIns="0" tIns="0" rIns="0" bIns="0" anchor="b"/><a:lstStyle/><a:p><a:endParaRPr lang="en-US"/></a:p></p:txBody></p:sp>`;
  const defaults = (size: number) =>
    `<a:lvl1pPr><a:defRPr sz="${size}"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr>`;
  const main = "application/vnd.openxmlformats-officedocument.presentationml.";
  const part = (name: string, type: string) =>
    `<Override PartName="/${name}" ContentType="${type}"/>`;
  return zip([
    {
      name: "[Content_Types].xml",
      data: `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>${[
        part("ppt/presentation.xml", `${main}presentation.main+xml`),
        part("ppt/slideMasters/slideMaster1.xml", `${main}slideMaster+xml`),
        part("ppt/slideLayouts/slideLayout1.xml", `${main}slideLayout+xml`),
        part(
          "ppt/theme/theme1.xml",
          "application/vnd.openxmlformats-officedocument.theme+xml",
        ),
        ...slides.map((_, index) =>
          part(`ppt/slides/slide${index + 1}.xml`, `${main}slide+xml`),
        ),
        ...(noted
          ? [
              part(
                "ppt/notesMasters/notesMaster1.xml",
                `${main}notesMaster+xml`,
              ),
              part(
                "ppt/theme/theme2.xml",
                "application/vnd.openxmlformats-officedocument.theme+xml",
              ),
            ]
          : []),
        ...slides.flatMap(({ notes }, index) =>
          notes
            ? [
                part(
                  `ppt/notesSlides/notesSlide${index + 1}.xml`,
                  `${main}notesSlide+xml`,
                ),
              ]
            : [],
        ),
        part(
          "docProps/core.xml",
          "application/vnd.openxmlformats-package.core-properties+xml",
        ),
      ].join("")}</Types>`,
    },
    {
      name: "_rels/.rels",
      data: relationships([
        { type: "officeDocument", target: "ppt/presentation.xml" },
        {
          type: "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties",
          target: "docProps/core.xml",
        },
      ]),
    },
    {
      name: "docProps/core.xml",
      data: `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${escapeXml(title)}</dc:title></cp:coreProperties>`,
    },
    {
      name: "ppt/presentation.xml",
      data: `${HEAD}<p:presentation ${NAMESPACES} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>${noted ? `<p:notesMasterIdLst><p:notesMasterId r:id="rId${slides.length + 3}"/></p:notesMasterIdLst>` : ""}<p:sldIdLst>${slides
        .map(
          (_, index) => `<p:sldId id="${index + 256}" r:id="rId${index + 2}"/>`,
        )
        .join(
          "",
        )}</p:sldIdLst><p:sldSz cx="${emu(SLIDE_WIDTH)}" cy="${emu(SLIDE_HEIGHT)}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    },
    {
      name: "ppt/_rels/presentation.xml.rels",
      data: relationships([
        { type: "slideMaster", target: "slideMasters/slideMaster1.xml" },
        ...slides.map((_, index) => ({
          type: "slide",
          target: `slides/slide${index + 1}.xml`,
        })),
        { type: "theme", target: "theme/theme1.xml" },
        ...(noted
          ? [
              {
                type: "notesMaster",
                target: "notesMasters/notesMaster1.xml",
              },
            ]
          : []),
      ]),
    },
    {
      name: "ppt/slideMasters/slideMaster1.xml",
      data: `${HEAD}<p:sldMaster ${NAMESPACES}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>${GROUP}${placeholder}</p:spTree></p:cSld>${COLOURS}<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle>${defaults(3300)}</p:titleStyle><p:bodyStyle>${defaults(2100)}</p:bodyStyle><p:otherStyle>${defaults(1800)}</p:otherStyle></p:txStyles></p:sldMaster>`,
    },
    {
      name: "ppt/slideMasters/_rels/slideMaster1.xml.rels",
      data: relationships([
        { type: "slideLayout", target: "../slideLayouts/slideLayout1.xml" },
        { type: "theme", target: "../theme/theme1.xml" },
      ]),
    },
    {
      name: "ppt/slideLayouts/slideLayout1.xml",
      data: `${HEAD}<p:sldLayout ${NAMESPACES} type="titleOnly" preserve="1"><p:cSld name="Genyxo"><p:spTree>${GROUP}${placeholder}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`,
    },
    {
      name: "ppt/slideLayouts/_rels/slideLayout1.xml.rels",
      data: relationships([
        { type: "slideMaster", target: "../slideMasters/slideMaster1.xml" },
      ]),
    },
    { name: "ppt/theme/theme1.xml", data: theme(deck) },
    ...(noted
      ? [
          { name: "ppt/theme/theme2.xml", data: theme(deck) },
          { name: "ppt/notesMasters/notesMaster1.xml", data: NOTES_MASTER },
          {
            name: "ppt/notesMasters/_rels/notesMaster1.xml.rels",
            data: relationships([
              { type: "theme", target: "../theme/theme2.xml" },
            ]),
          },
        ]
      : []),
    ...entries,
  ]);
}
