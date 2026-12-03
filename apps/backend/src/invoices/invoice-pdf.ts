import PDFDocument from "pdfkit";
import { LOGO_PATHS, LOGO_SIZE } from "./invoice-logo";

export type InvoiceParty = {
  name: string;
  /** Person at a company buyer. */
  contact?: string | null;
  lines: string[];
  taxId: string | null;
  registration?: string | null;
  email: string | null;
};

export type InvoiceDocument = {
  number: string;
  issuedAt: Date;
  orderedAt: Date;
  paidAt: Date | null;
  orderReference: string;
  currency: string;
  description: string;
  subtotal: number;
  tax: number;
  total: number;
  paymentMethod: string;
  taxNote: string | null;
  seller: InvoiceParty;
  buyer: InvoiceParty;
};

// Inter covers Latin, Cyrillic and Greek, so names and addresses print as typed.
const FONTS = {
  regular:
    require.resolve("@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf"),
  medium:
    require.resolve("@expo-google-fonts/inter/500Medium/Inter_500Medium.ttf"),
  bold: require.resolve("@expo-google-fonts/inter/600SemiBold/Inter_600SemiBold.ttf"),
};

const INK = "#12231d";
const MUTED = "#5d6d67";
const LINE = "#e1ebe6";
const TINT = "#f3f7f5";
const BRAND = "#123d32";
const PAID = "#127a4e";

/** Renders an invoice as an A4 PDF. Output depends only on the invoice. */
export function renderInvoicePdf(invoice: InvoiceDocument): Promise<Buffer> {
  const doc = new PDFDocument({
    size: "A4",
    margin: 56,
    info: {
      Title: `Invoice ${invoice.number}`,
      Author: invoice.seller.name,
      Subject: `Invoice ${invoice.number}`,
      Creator: "Genyxo",
      Producer: "Genyxo",
      CreationDate: invoice.issuedAt,
      ModDate: invoice.issuedAt,
    },
    lang: "en",
    displayTitle: true,
    pdfVersion: "1.7",
  });
  doc.registerFont("regular", FONTS.regular);
  doc.registerFont("medium", FONTS.medium);
  doc.registerFont("bold", FONTS.bold);

  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const left = 56;
  const right = doc.page.width - 56;
  const width = right - left;
  const money = (value: number) =>
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: invoice.currency,
    }).format(value);
  const date = (value: Date) =>
    new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(value);

  /* Header: mark, brand, document title and number. */
  doc.roundedRect(left, 56, 34, 34, 9).fill(BRAND);
  doc.save();
  doc.translate(left + 7, 63).scale(20 / LOGO_SIZE);
  for (const path of LOGO_PATHS) doc.path(path).fill("#ffffff");
  doc.restore();
  doc
    .font("bold")
    .fontSize(17)
    .fillColor(INK)
    .text("Genyxo", left + 44, 63);

  doc.font("medium").fontSize(9).fillColor(MUTED).text("INVOICE", left, 58, {
    width,
    align: "right",
    characterSpacing: 1.2,
  });
  doc
    .font("bold")
    .fontSize(15)
    .fillColor(INK)
    .text(invoice.number, left, 71, { width, align: "right" });

  /* Key dates and status. */
  const meta: [string, string][] = [
    ["Issue date", date(invoice.issuedAt)],
    invoice.paidAt
      ? ["Payment date", date(invoice.paidAt)]
      : ["Order date", date(invoice.orderedAt)],
    ["Order", invoice.orderReference],
    ["Status", "Paid"],
  ];
  const metaTop = 124;
  const column = width / meta.length;
  meta.forEach(([label, value], index) => {
    const x = left + column * index;
    doc.font("regular").fontSize(8.5).fillColor(MUTED).text(label, x, metaTop);
    doc
      .font("medium")
      .fontSize(10.5)
      .fillColor(label === "Status" ? PAID : INK)
      .text(value, x, metaTop + 14, { width: column - 12 });
  });
  doc
    .moveTo(left, metaTop + 44)
    .lineTo(right, metaTop + 44)
    .lineWidth(0.8)
    .strokeColor(LINE)
    .stroke();

  /* Seller and buyer. */
  const partiesTop = metaTop + 66;
  const half = (width - 32) / 2;
  const party = (title: string, who: InvoiceParty, x: number) => {
    doc
      .font("regular")
      .fontSize(8.5)
      .fillColor(MUTED)
      .text(title, x, partiesTop);
    doc
      .font("bold")
      .fontSize(11)
      .fillColor(INK)
      .text(who.name, x, partiesTop + 15, { width: half });
    doc.font("regular").fontSize(9.5).fillColor(INK);
    const rows = [
      who.contact ? `Attn: ${who.contact}` : null,
      ...who.lines,
      who.taxId ? `Tax ID: ${who.taxId}` : null,
      who.registration ? `Reg. no: ${who.registration}` : null,
      who.email,
    ].filter((row): row is string => Boolean(row));
    for (const row of rows)
      doc.text(row, x, undefined, { width: half, lineGap: 2 });
    return doc.y;
  };
  const sellerBottom = party("From", invoice.seller, left);
  const buyerBottom = party("Bill to", invoice.buyer, left + half + 32);

  /* Line items. */
  let y = Math.max(sellerBottom, buyerBottom) + 34;
  const cols = {
    description: left + 12,
    quantity: left + width * 0.58,
    unit: left + width * 0.68,
    amount: left + width * 0.84,
  };
  const numeric = width * 0.16 - 12;
  doc.roundedRect(left, y, width, 28, 6).fill(TINT);
  doc.font("medium").fontSize(8.5).fillColor(MUTED);
  doc.text("Description", cols.description, y + 10);
  doc.text("Qty", cols.quantity, y + 10, {
    width: width * 0.08,
    align: "right",
  });
  doc.text("Unit price", cols.unit, y + 10, { width: numeric, align: "right" });
  doc.text("Amount", cols.amount, y + 10, { width: numeric, align: "right" });
  y += 40;
  doc.font("medium").fontSize(10.5).fillColor(INK);
  doc.text(invoice.description, cols.description, y, { width: width * 0.52 });
  const itemBottom = doc.y;
  doc.font("regular").fontSize(10.5);
  doc.text("1", cols.quantity, y, { width: width * 0.08, align: "right" });
  doc.text(money(invoice.subtotal), cols.unit, y, {
    width: numeric,
    align: "right",
  });
  doc.text(money(invoice.subtotal), cols.amount, y, {
    width: numeric,
    align: "right",
  });
  doc
    .font("regular")
    .fontSize(8.5)
    .fillColor(MUTED)
    .text(
      "Prepaid AI credits, delivered to the account balance",
      cols.description,
      itemBottom + 3,
      {
        width: width * 0.52,
      },
    );
  y = doc.y + 14;
  doc
    .moveTo(left, y)
    .lineTo(right, y)
    .lineWidth(0.8)
    .strokeColor(LINE)
    .stroke();

  /* Totals. */
  const labelX = left + width * 0.5;
  const labelWidth = width * 0.3;
  const valueX = left + width * 0.8;
  const valueWidth = width * 0.2;
  const total = (label: string, value: string, strong = false) => {
    y += strong ? 14 : 10;
    doc
      .font(strong ? "bold" : "regular")
      .fontSize(strong ? 12 : 10)
      .fillColor(strong ? INK : MUTED)
      .text(label, labelX, y, { width: labelWidth });
    doc
      .font(strong ? "bold" : "medium")
      .fillColor(INK)
      .text(value, valueX, y, { width: valueWidth, align: "right" });
    y = doc.y;
  };
  total("Subtotal", money(invoice.subtotal));
  total("Tax", money(invoice.tax));
  y += 6;
  doc
    .moveTo(labelX, y)
    .lineTo(right, y)
    .lineWidth(0.8)
    .strokeColor(LINE)
    .stroke();
  total(`Total (${invoice.currency})`, money(invoice.total), true);
  total("Amount paid", money(invoice.total));
  total("Amount due", money(0));

  /* Payment and tax notes. */
  y += 30;
  doc
    .font("regular")
    .fontSize(9)
    .fillColor(MUTED)
    .text(
      `Paid in full${invoice.paidAt ? ` on ${date(invoice.paidAt)}` : ""} by ${invoice.paymentMethod}.`,
      left,
      y,
      { width },
    );
  if (invoice.taxNote) doc.text(invoice.taxNote, left, doc.y + 4, { width });

  /* Footer. */
  const footerY = doc.page.height - 56 - 24;
  doc
    .moveTo(left, footerY - 10)
    .lineTo(right, footerY - 10)
    .lineWidth(0.8)
    .strokeColor(LINE)
    .stroke();
  doc
    .font("regular")
    .fontSize(8.5)
    .fillColor(MUTED)
    .text(
      `Questions about this invoice? Write to ${invoice.seller.email || "info@genyxo.com"} and quote ${invoice.number}.`,
      left,
      footerY,
      { width, align: "left", lineBreak: false },
    );

  doc.end();
  return done;
}
