import { inflateRawSync } from "node:zlib";
import { renderPptx } from "./render/pptx";
import { renderSlidesPdf } from "./render/slides-pdf";
import {
  contrastOf,
  parseDeck,
  slideLayouts,
  slidePalette,
  slideThemes,
  writeDeck,
} from "@genyxo/contracts";

const source = `%% theme sand

%% layout title

# Море

Підзаголовок

---

%% layout columns
%% notes Перша нотатка
%% notes друга

# Два боки

- ліво

|||

- право

---

%% layout image

# Фото

![Риба](/api/chat/media/x)

Підпис`;

function files(data: Buffer) {
  const found = new Map<string, string>();
  let at = 0;
  while (data.readUInt32LE(at) === 0x04034b50) {
    const size = data.readUInt32LE(at + 18);
    const name = data.readUInt16LE(at + 26);
    const start = at + 30 + name + data.readUInt16LE(at + 28);
    found.set(
      data.toString("utf8", at + 30, at + 30 + name),
      inflateRawSync(data.subarray(start, start + size)).toString("utf8"),
    );
    at = start + size;
  }
  return found;
}

describe("slides", () => {
  it("reads and writes the same deck", () => {
    const deck = parseDeck(source);
    expect(deck.theme).toBe("sand");
    expect(deck.slides.map(({ layout }) => layout)).toEqual([
      "title",
      "columns",
      "image",
    ]);
    expect(deck.slides[1]).toMatchObject({
      body: "- ліво",
      side: "- право",
      notes: "Перша нотатка\nдруга",
    });
    expect(deck.slides[2]).toMatchObject({
      image: { url: "/api/chat/media/x", alt: "Риба" },
      body: "Підпис",
    });
    expect(writeDeck(deck)).toBe(source);
  });

  it("guesses layouts and keeps text that has no place", () => {
    const deck = parseDeck(
      "# Обкладинка\nрядок\n\n---\n\n## Пункти\n- a\n\n---\n\n```\n---\n```\n\n---\n\n%% layout blank\n# Назва\n\nтекст",
    );
    expect(deck.slides.map(({ layout }) => layout)).toEqual([
      "title",
      "text",
      "blank",
      "blank",
    ]);
    expect(deck.slides[2].body).toBe("```\n---\n```");
    expect(deck.slides[3].body).toBe("## Назва\n\nтекст");
    expect(parseDeck("").slides).toEqual([]);
  });

  it("keeps a custom look and refuses unsafe colours", () => {
    const look =
      "%% theme custom background=#102030 ink=#ffffff accent=#ffcc00 weight=light";
    const deck = parseDeck(`${look}\n\n# A`);
    expect(deck.theme).toBeNull();
    expect(writeDeck(deck).split("\n")[0]).toBe(look);
    expect(
      parseDeck('%% theme custom background=red"/> ink=#fff\n# A').style
        .background,
    ).toBe("#ffffff");
  });

  it("does not let typed text break the deck apart", () => {
    const deck = parseDeck("# A\n\ntext");
    const typed = {
      ...deck,
      slides: [{ ...deck.slides[0], body: "a\n\n---\n\n%% layout quote" }],
    };
    expect(parseDeck(writeDeck(typed)).slides).toHaveLength(1);
  });

  it("stays readable in every theme", () => {
    for (const style of Object.values(slideThemes))
      for (const layout of slideLayouts) {
        const { background, ink, muted, accent } = slidePalette(style, layout);
        expect(contrastOf(ink, background)).toBeGreaterThan(4.5);
        expect(contrastOf(muted, background)).toBeGreaterThan(3);
        expect(contrastOf(accent, background)).toBeGreaterThan(3);
      }
  });

  it("builds PowerPoint and PDF with notes, tables and formulas", async () => {
    const deck = parseDeck(
      `${source}\n\n---\n\n# Дані & <b>\n\n| A | B |\n|---|---|\n| 1 | $x^2$ |\n\n$$\\frac{a}{b}$$\n\n${"довгий текст ".repeat(400)}`,
    );
    const parts = files(renderPptx("Море", deck, new Map()));
    expect(parts.get("ppt/presentation.xml")).toContain('id="259"');
    expect(parts.get("ppt/notesSlides/notesSlide2.xml")).toContain("друга");
    const last = parts.get("ppt/slides/slide4.xml") ?? "";
    expect(last).toContain("<a:tbl>");
    expect(last).toContain("<m:f>");
    expect(last).toContain("xmlns:m=");
    expect(last).toContain("&amp;");
    const pdf = await renderSlidesPdf("Море", deck, new Map());
    expect(pdf.toString("latin1").match(/\/Type \/Page\b/g)).toHaveLength(4);
  });
});
