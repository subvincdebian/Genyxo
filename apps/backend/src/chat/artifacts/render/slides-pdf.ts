import PDFDocument from "pdfkit";
import {
  pageNumberBox,
  SLIDE_HEIGHT,
  SLIDE_WIDTH,
  slideBoxes,
  slidePalette,
  type Deck,
  type Slide,
} from "@genyxo/contracts";
import { Printer, SIZE } from "./pdf";
import { PdfFonts } from "./pdf-fonts";
import {
  imageFrame,
  SlideLayouter,
  slideLook,
  TITLE_LEADING,
  titleFace,
} from "./slides-layout";

const POINT = 0.75;
const PAGE: [number, number] = [SLIDE_WIDTH * POINT, SLIDE_HEIGHT * POINT];

export const slideLayouter = (pictures: ReadonlyMap<string, Buffer>) =>
  new SlideLayouter(
    new Printer(new PDFDocument({ size: PAGE, margin: 0 }), pictures),
  );

export function renderSlidesPdf(
  title: string,
  deck: Deck,
  pictures: ReadonlyMap<string, Buffer>,
): Promise<Buffer> {
  const doc = new PDFDocument({
    size: PAGE,
    margin: 0,
    autoFirstPage: false,
    info: { Title: title, Creator: "Genyxo", Producer: "Genyxo" },
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  const layouter = slideLayouter(pictures);
  const printer = new Printer(doc, pictures);
  const fonts = new PdfFonts(doc);
  const { style } = deck;
  const paint = (slide: Slide, index: number) => {
    const palette = slidePalette(style, slide.layout);
    doc.addPage();
    doc.scale(POINT);
    doc.rect(0, 0, SLIDE_WIDTH, SLIDE_HEIGHT).fill(palette.background);
    const frame = slideBoxes[slide.layout].image;
    const data = slide.image && pictures.get(slide.image.url);
    const place = frame && data && imageFrame(frame, data);
    if (data && place) {
      const { x, y, width, height } = place;
      try {
        doc.save();
        doc.roundedRect(x, y, width, height, 10).clip();
        doc.image(data, x, y, { width, height });
      } finally {
        doc.restore();
      }
    }
    for (const part of layouter.place(slide, style)) {
      const { box, size, top, ink } = part;
      const scale = part.part === "title" ? 1 : size / SIZE;
      printer.look = {
        ...slideLook(palette, ink),
        tall: box.height / scale,
      };
      printer.y = 0;
      doc.save();
      doc.translate(box.x, top).scale(scale);
      if (part.part === "title")
        printer.print(
          printer.lines(part.inlines, box.width, {
            size,
            face: titleFace(style),
            leading: TITLE_LEADING,
          }),
          0,
        );
      else
        for (const { block } of part.blocks)
          printer.block(block, 0, box.width / scale, false);
      doc.restore();
    }
    if (index && slide.layout !== "section") {
      const { x, y, width, size } = pageNumberBox;
      const text = String(index + 1);
      doc.fillColor(palette.muted);
      fonts.draw(
        "regular",
        text,
        size,
        x + width - fonts.width("regular", text, size),
        y + size,
      );
    }
  };
  (deck.slides.length ? deck.slides : [null]).forEach((slide, index) => {
    if (slide) paint(slide, index);
    else doc.addPage();
  });
  doc.end();
  return done;
}
