import {
  textOf,
  titleGroups,
  type Align,
  type Block,
  type Inline,
  type RenderInput,
  type TextStyle,
} from "./document-model";
import { escapeXml, wordMath } from "./docx-math";
import { pictureSize } from "./image-size";
import { readMath } from "./math-tree";
import { zip, type ZipEntry } from "./zip";

const NAMESPACES =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const RELATION =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const EMU = 9_525;
const TEXT_WIDTH = 9_355;
const MAX_LIST = 8;

type Relation = Readonly<{
  id: string;
  type: string;
  target: string;
  external?: boolean;
}>;
type Place = Readonly<{ indent: number; list: number; quote: boolean }>;

const font = (name: string) =>
  `<w:rFonts w:ascii="${name}" w:hAnsi="${name}" w:cs="${name}" w:eastAsia="${name}"/>`;

const style = (
  id: string,
  name: string,
  paragraph: string,
  run: string,
  extra = '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/>',
) =>
  `<w:style w:type="paragraph" w:styleId="${id}"${id === "Normal" ? ' w:default="1"' : ""}><w:name w:val="${name}"/>${id === "Normal" ? "" : extra}<w:qFormat/><w:pPr>${paragraph}</w:pPr><w:rPr>${run}</w:rPr></w:style>`;

const heading = (level: number, size: number) =>
  style(
    `Heading${level}`,
    `heading ${level}`,
    `<w:keepNext/><w:keepLines/><w:spacing w:before="${level === 1 ? 360 : 240}" w:after="120" w:line="288" w:lineRule="auto"/><w:ind w:firstLine="0"/><w:outlineLvl w:val="${level - 1}"/>`,
    `<w:b/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/>`,
  );

const STYLES = `${HEAD}<w:styles ${NAMESPACES}><w:docDefaults><w:rPrDefault><w:rPr>${font("Times New Roman")}<w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:rPrDefault><w:pPrDefault/></w:docDefaults>${style("Normal", "Normal", '<w:spacing w:after="120" w:line="360" w:lineRule="auto"/>', "")}${heading(1, 32)}${heading(2, 30)}${heading(3, 28)}${heading(4, 28)}${heading(5, 28)}${heading(6, 28)}${style("Code", "Code", '<w:keepLines/><w:shd w:val="clear" w:color="auto" w:fill="F4F5F4"/><w:spacing w:after="0" w:line="260" w:lineRule="auto"/>', `${font("Consolas")}<w:sz w:val="20"/><w:szCs w:val="20"/>`)}${style("Cell", "Table text", '<w:spacing w:before="40" w:after="40" w:line="260" w:lineRule="auto"/>', '<w:sz w:val="24"/><w:szCs w:val="24"/>')}</w:styles>`;

const bullets = ["•", "–", "▪"];
const levels = (ordered: boolean) =>
  Array.from(
    { length: MAX_LIST + 1 },
    (_, level) =>
      `<w:lvl w:ilvl="${level}"><w:start w:val="1"/><w:numFmt w:val="${ordered ? (level % 3 === 1 ? "lowerLetter" : level % 3 === 2 ? "lowerRoman" : "decimal") : "bullet"}"/><w:lvlText w:val="${ordered ? `%${level + 1}.` : bullets[level % 3]}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${(level + 1) * 425}" w:hanging="425"/></w:pPr></w:lvl>`,
  ).join("");

class Writer {
  readonly relations: Relation[] = [
    { id: "rStyles", type: "styles", target: "styles.xml" },
    { id: "rNumbers", type: "numbering", target: "numbering.xml" },
    { id: "rFooter", type: "footer", target: "footer1.xml" },
  ];
  readonly media: ZipEntry[] = [];
  readonly lists: { ordered: boolean; start: number; level: number }[] = [];
  private readonly links = new Map<string, string>();
  private readonly known = new Map<string, string>();

  constructor(private readonly pictures: ReadonlyMap<string, Buffer>) {}

  document(blocks: readonly Block[]): string {
    const place = { indent: 0, list: 0, quote: false };
    const starts = titleGroups(blocks);
    if (!starts.length) return this.blocks(blocks, place);
    const end = blocks.findIndex((block) => block.kind === "page");
    const page = blocks.slice(0, end);
    const lines = page.reduce(
      (sum, block) =>
        block.kind === "text" || block.kind === "heading"
          ? sum +
            Math.ceil(textOf(block.inlines).length / 62) +
            block.inlines.filter((node) => node.kind === "break").length
          : sum,
      0,
    );
    const last = page.at(-1);
    const parts =
      starts.length +
      (last?.kind === "text" && last.align === "center" ? 0 : 1);
    const free = Math.floor(Math.max(0, 13_400 - lines * 620) / parts);
    const spacer = `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="${Math.max(20, free)}" w:lineRule="exact"/></w:pPr></w:p>`;
    return (
      page
        .map(
          (block, index) =>
            (starts.includes(index) ? spacer : "") + this.block(block, place),
        )
        .join("") + this.blocks(blocks.slice(end), place)
    );
  }

  blocks(blocks: readonly Block[], place: Place): string {
    return blocks.map((block) => this.block(block, place)).join("");
  }

  private paragraph(
    content: string,
    place: Place,
    options: Readonly<{
      style?: string;
      align?: Align;
      number?: string;
      border?: string;
      spacing?: string;
    }> = {},
  ) {
    const properties = [
      options.style ? `<w:pStyle w:val="${options.style}"/>` : "",
      options.number ?? "",
      options.border || place.quote
        ? `<w:pBdr>${options.border ?? '<w:left w:val="single" w:sz="12" w:space="10" w:color="B9C4BF"/>'}</w:pBdr>`
        : "",
      options.spacing ?? "",
      place.indent && !options.number
        ? `<w:ind w:left="${place.indent}" w:firstLine="0"/>`
        : "",
      options.align && options.align !== "left"
        ? `<w:jc w:val="${options.align}"/>`
        : "",
    ].join("");
    return `<w:p>${properties ? `<w:pPr>${properties}</w:pPr>` : ""}${content}</w:p>`;
  }

  private block(block: Block, place: Place): string {
    switch (block.kind) {
      case "heading":
        return this.paragraph(this.inlines(block.inlines), place, {
          style: `Heading${Math.min(6, block.level)}`,
          align: block.align,
        });
      case "text":
        return this.paragraph(this.inlines(block.inlines), place, {
          align: block.align,
        });
      case "math": {
        const node = readMath(block.tex, true);
        return this.paragraph(
          node ? wordMath(node, true) : this.run(block.tex, { code: true }),
          place,
          { align: "center" },
        );
      }
      case "code":
        return `${block.text
          .split("\n")
          .map((line) =>
            this.paragraph(this.run(line, {}), place, { style: "Code" }),
          )
          .join("")}${this.paragraph("", place, {
          spacing: '<w:spacing w:after="0" w:line="120" w:lineRule="exact"/>',
        })}`;
      case "quote":
        return this.blocks(block.blocks, {
          ...place,
          indent: place.indent + 340,
          quote: true,
        });
      case "rule":
        return this.paragraph("", place, {
          border:
            '<w:bottom w:val="single" w:sz="6" w:space="1" w:color="B9C4BF"/>',
        });
      case "page":
        return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
      case "image":
        return this.paragraph(this.picture(block.url, block.alt), place, {
          align: "center",
        });
      case "table":
        return this.table(block);
      case "list": {
        const level = Math.min(place.list, MAX_LIST);
        this.lists.push({ ordered: block.ordered, start: block.start, level });
        const number = this.lists.length;
        return block.items
          .map((item) => {
            const [first, ...rest] = item.blocks;
            const mark =
              item.checked === null
                ? ""
                : this.run(item.checked ? "☑ " : "☐ ", {});
            const own = first?.kind === "text" ? first : null;
            const inner = {
              ...place,
              indent: (level + 1) * 425,
              list: place.list + 1,
            };
            return (
              this.paragraph(
                mark + (own ? this.inlines(own.inlines) : ""),
                place,
                item.checked === null
                  ? {
                      number: `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${number}"/></w:numPr>`,
                    }
                  : {},
              ) + this.blocks(own ? rest : item.blocks, inner)
            );
          })
          .join("");
      }
    }
  }

  private table(block: Extract<Block, { kind: "table" }>) {
    const columns = Math.max(1, block.align.length);
    const width = Math.floor(TEXT_WIDTH / columns);
    const border = ["top", "left", "bottom", "right", "insideH", "insideV"]
      .map(
        (side) =>
          `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`,
      )
      .join("");
    const place = { indent: 0, list: 0, quote: false };
    const rows = block.rows
      .map(
        (row, index) =>
          `<w:tr><w:trPr><w:cantSplit/>${index ? "" : "<w:tblHeader/>"}</w:trPr>${row
            .map(
              (cell, column) =>
                `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/><w:vAlign w:val="center"/></w:tcPr>${this.paragraph(
                  this.inlines(cell, index ? {} : { bold: true }),
                  place,
                  {
                    style: "Cell",
                    align: index ? block.align[column] : "center",
                  },
                )}</w:tc>`,
            )
            .join("")}</w:tr>`,
      )
      .join("");
    return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:jc w:val="center"/><w:tblBorders>${border}</w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${width}"/>`.repeat(columns)}</w:tblGrid>${rows}</w:tbl>${this.paragraph(
      "",
      place,
      { spacing: '<w:spacing w:after="0" w:line="200" w:lineRule="exact"/>' },
    )}`;
  }

  private inlines(nodes: readonly Inline[], base: TextStyle = {}): string {
    return nodes
      .map((node) => {
        if (node.kind === "break") return "<w:r><w:br/></w:r>";
        if (node.kind === "math") {
          const tree = readMath(node.tex, false);
          return tree
            ? wordMath(tree, false)
            : this.run(node.tex, { code: true });
        }
        const styles = { ...base, ...node.style };
        const run = this.run(node.text, styles);
        return styles.link
          ? `<w:hyperlink r:id="${this.link(styles.link)}">${run}</w:hyperlink>`
          : run;
      })
      .join("");
  }

  private run(text: string, styles: TextStyle): string {
    const properties = [
      styles.code ? font("Consolas") : "",
      styles.bold ? "<w:b/>" : "",
      styles.italic ? "<w:i/>" : "",
      styles.strike ? "<w:strike/>" : "",
      styles.link ? '<w:color w:val="0B6B4F"/>' : "",
      styles.underline || styles.link ? '<w:u w:val="single"/>' : "",
      styles.script
        ? `<w:vertAlign w:val="${styles.script === "sup" ? "superscript" : "subscript"}"/>`
        : "",
    ].join("");
    return `<w:r>${properties ? `<w:rPr>${properties}</w:rPr>` : ""}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
  }

  private link(url: string) {
    let id = this.links.get(url);
    if (!id) {
      id = `rLink${this.links.size + 1}`;
      this.links.set(url, id);
      this.relations.push({
        id,
        type: "hyperlink",
        target: url,
        external: true,
      });
    }
    return id;
  }

  private picture(url: string, alt: string): string {
    const data = this.pictures.get(url);
    const size = data && pictureSize(data);
    if (!data || !size?.width || !size.height)
      return this.run(alt ? `[${alt}]` : "", { italic: true });
    let id = this.known.get(url);
    if (!id) {
      id = `rImage${this.known.size + 1}`;
      this.known.set(url, id);
      const name = `image${this.known.size}.${size.type}`;
      this.media.push({ name: `word/media/${name}`, data });
      this.relations.push({ id, type: "image", target: `media/${name}` });
    }
    const scale = Math.min(1, 620 / size.width, 820 / size.height);
    const width = Math.round(size.width * scale * EMU);
    const height = Math.round(size.height * scale * EMU);
    const number = this.known.size;
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${width}" cy="${height}"/><wp:docPr id="${number}" name="Picture ${number}" descr="${escapeXml(alt)}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${number}" name="Picture ${number}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${width}" cy="${height}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  }

  numbering() {
    return `${HEAD}<w:numbering ${NAMESPACES}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${levels(false)}</w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${levels(true)}</w:abstractNum>${this.lists
      .map(
        ({ ordered, start, level }, index) =>
          `<w:num w:numId="${index + 1}"><w:abstractNumId w:val="${ordered ? 1 : 0}"/>${ordered ? `<w:lvlOverride w:ilvl="${level}"><w:startOverride w:val="${start}"/></w:lvlOverride>` : ""}</w:num>`,
      )
      .join("")}</w:numbering>`;
  }
}

const relations = (items: readonly Relation[]) =>
  `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items
    .map(
      ({ id, type, target, external }) =>
        `<Relationship Id="${id}" Type="${type.startsWith("http") ? type : `${RELATION}/${type}`}" Target="${escapeXml(target)}"${external ? ' TargetMode="External"' : ""}/>`,
    )
    .join("")}</Relationships>`;

export function renderDocx(input: RenderInput): Buffer {
  const writer = new Writer(input.pictures);
  const body = writer.document(input.blocks);
  const word = "application/vnd.openxmlformats-officedocument.wordprocessingml";
  return zip([
    {
      name: "[Content_Types].xml",
      data: `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="${word}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${word}.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="${word}.numbering+xml"/><Override PartName="/word/footer1.xml" ContentType="${word}.footer+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    },
    {
      name: "_rels/.rels",
      data: relations([
        {
          id: "rDocument",
          type: "officeDocument",
          target: "word/document.xml",
        },
        {
          id: "rCore",
          type: "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties",
          target: "docProps/core.xml",
        },
      ]),
    },
    {
      name: "docProps/core.xml",
      data: `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${escapeXml(input.title)}</dc:title></cp:coreProperties>`,
    },
    {
      name: "word/document.xml",
      data: `${HEAD}<w:document ${NAMESPACES}><w:body>${body}<w:sectPr><w:footerReference w:type="default" r:id="rFooter"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="850" w:bottom="1134" w:left="1701" w:header="567" w:footer="567" w:gutter="0"/><w:titlePg/></w:sectPr></w:body></w:document>`,
    },
    { name: "word/styles.xml", data: STYLES },
    { name: "word/numbering.xml", data: writer.numbering() },
    {
      name: "word/footer1.xml",
      data: `${HEAD}<w:ftr ${NAMESPACES}><w:p><w:pPr><w:spacing w:after="0"/><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:sz w:val="22"/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:rPr><w:sz w:val="22"/></w:rPr><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:rPr><w:sz w:val="22"/></w:rPr><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`,
    },
    {
      name: "word/_rels/document.xml.rels",
      data: relations(writer.relations),
    },
    ...writer.media,
  ]);
}
