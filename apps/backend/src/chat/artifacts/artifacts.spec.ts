import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import { inflateRawSync } from "node:zlib";
import { FindOperator, type Repository } from "typeorm";
import type { Conversation } from "../conversation.entity";
import { ChatLibraryItem } from "../library-item.entity";
import type { GeneratedMedia } from "../media/generated-media.entity";
import { ChatArtifact, ChatArtifactVersion } from "./artifact.entity";
import { artifactIdOf, titleFrom } from "./artifact-kinds";
import { artifactPrompt, salvageFile, wantedKind } from "./artifact-prompt";
import {
  applyPatch,
  ArtifactStream,
  readTarget,
  type ArtifactTarget,
} from "./artifact-stream";
import { ArtifactsService } from "./artifacts.service";
import { readDocument, titleGroups } from "./render/document-model";
import { renderDocx } from "./render/docx";
import { renderPdf } from "./render/pdf";

type Row = Record<string, unknown>;

class Table {
  rows: Row[] = [];
  private next = 1;
  private hits(where: Row) {
    return this.rows.filter((row) =>
      Object.entries(where).every(([key, value]) => {
        if (value instanceof FindOperator && value.type === "not")
          return row[key] !== null && row[key] !== undefined;
        const list = (value as { _value?: unknown })?._value;
        return Array.isArray(list)
          ? list.includes(row[key])
          : row[key] === value;
      }),
    );
  }
  insert(row: Row) {
    this.rows.push({
      id: this.next++,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...row,
    });
    return Promise.resolve();
  }
  update(where: Row, patch: Row) {
    const hits = this.hits(where);
    hits.forEach((row) => Object.assign(row, patch));
    return Promise.resolve({ affected: hits.length });
  }
  delete(where: Row) {
    const hits = new Set(this.hits(where));
    this.rows = this.rows.filter((row) => !hits.has(row));
    return Promise.resolve({ affected: hits.size });
  }
  find(options: {
    where: Row;
    order?: Row;
    skip?: number;
    take?: number;
    withDeleted?: boolean;
  }) {
    const [[key, way] = ["id", "ASC"]] = Object.entries(options.order ?? {});
    return Promise.resolve(
      this.hits(options.where)
        .filter((row) => options.withDeleted || !row.deletedAt)
        .sort(
          (a, b) =>
            (Number(a[key]) - Number(b[key])) * (way === "DESC" ? -1 : 1),
        )
        .slice(options.skip ?? 0)
        .slice(0, options.take)
        .map((row) => ({ ...row })),
    );
  }
  async findOne(options: { where: Row; withDeleted?: boolean }) {
    return (await this.find(options))[0] ?? null;
  }
  async findOneOrFail(options: { where: Row }) {
    const row = await this.findOne(options);
    if (!row) throw new Error("missing");
    return row;
  }
}

function setup() {
  const artifacts = new Table();
  const versions = new Table();
  const library = new Table();
  const chats = new Table();
  const media = new Table();
  chats.rows.push({ id: 5, userId: 1 }, { id: 6, userId: 2 });
  const manager = {
    getRepository: (entity: unknown) =>
      entity === ChatArtifact
        ? artifacts
        : entity === ChatArtifactVersion
          ? versions
          : entity === ChatLibraryItem
            ? library
            : media,
    transaction: (run: (inner: unknown) => Promise<unknown>) => run(manager),
  };
  const service = new ArtifactsService(
    Object.assign(artifacts, {
      manager,
    }) as unknown as Repository<ChatArtifact>,
    versions as unknown as Repository<ChatArtifactVersion>,
    chats as unknown as Repository<Conversation>,
    media as unknown as Repository<GeneratedMedia>,
  );
  return { service, artifacts, versions, library, media };
}

async function read(chunks: readonly string[]) {
  const log: { text: string; closed: [ArtifactTarget, string, boolean][] } = {
    text: "",
    closed: [],
  };
  const stream = new ArtifactStream({
    text: (token) => {
      log.text += token;
      return Promise.resolve(true);
    },
    open: () => Promise.resolve(),
    part: () => Promise.resolve(),
    close: (...done) => {
      log.closed.push(done);
      return Promise.resolve();
    },
  });
  for (const chunk of chunks) await stream.push(chunk);
  await stream.end();
  return log;
}

const zipText = (data: Buffer, name: string) => {
  let at = 0;
  while (data.readUInt32LE(at) === 0x04034b50) {
    const size = data.readUInt32LE(at + 18);
    const length = data.readUInt16LE(at + 26);
    const own = data.toString("utf8", at + 30, at + 30 + length);
    const body = data.subarray(at + 30 + length, at + 30 + length + size);
    if (own === name) return inflateRawSync(body).toString("utf8");
    at += 30 + length + size;
  }
  throw new Error(`no ${name}`);
};

describe("files made in a chat", () => {
  it("separates a file from the answer wherever the stream is cut", async () => {
    const source =
      'До <b> <genyxo-file kind="doc" title="Звіт">\n# A < b\n</genyxo-file> після';
    for (const size of [1, 3, 7, 200]) {
      const chunks = source.match(new RegExp(`[\\s\\S]{1,${size}}`, "g")) ?? [];
      const { text, closed } = await read(chunks);
      expect(text).toBe("До <b>  після");
      expect(closed).toEqual([
        [{ action: "create", kind: "doc", title: "Звіт" }, "\n# A < b\n", true],
      ]);
    }
  });

  it("keeps an unfinished file and refuses unknown targets", async () => {
    const { closed } = await read(['<genyxo-file title="A">text </gen']);
    expect(closed[0].slice(1)).toEqual(["text </gen", false]);
    expect(readTarget('<genyxo-file id="../x"')).toBeNull();
    expect(readTarget('<genyxo-file kind="exe"')).toBeNull();
  });

  it("changes only the named place and refuses text that is not there", () => {
    const patch = (from: string, to: string) =>
      `<<<<<<< SEARCH\n${from}\n=======\n${to}\n>>>>>>> REPLACE`;
    expect(applyPatch("one $1 two\nthree", patch("two three", "2 $& 3"))).toBe(
      "one $1 2 $& 3",
    );
    expect(applyPatch("one", patch("four", "4"))).toBeNull();
    expect(applyPatch("one", "nothing")).toBeNull();
  });

  it("notices a request for a file in several languages", () => {
    for (const [text, kind] of [
      ["напиши лабораторну роботу мені", "doc"],
      ["сделай PDF про китов", "doc"],
      ["write me a report about bees", "doc"],
      ["erstelle einen Bericht", "doc"],
      ["зроби презентацію про море", "slides"],
      ["create slides about bees", "slides"],
      ["сделай таблицу excel с бюджетом", "sheet"],
      ["make a spreadsheet of my costs", "sheet"],
      ["сделай график продаж по месяцам", "chart"],
      ["make a bar chart of rainfall", "chart"],
      ["create a flowchart of the order process", "board"],
      ["зроби схему реєстрації", "board"],
      ["сделай макет экрана входа", "design"],
      ["create a poster for the concert", "design"],
      ["що таке pdf?", null],
      ["what is powerpoint", null],
      ["write a function", null],
      ["привет", null],
    ])
      expect([text, wantedKind(text ?? "")]).toEqual([text, kind]);
    expect(artifactPrompt([], { text: "hi", asked: null }).length).toBeLessThan(
      1_000,
    );
    const asked = artifactPrompt([], { text: "море", asked: "slides" });
    expect(asked).toContain('kind="slides": slides');
    expect(asked).not.toContain('kind="sheet": the');
  });

  it("saves a table or slides that a model wrote without the tag", () => {
    expect(
      salvageFile(
        "sheet",
        "Ось:\n\n| Назва | Ціна |\n|---|--:|\n| **Сік**, 1 л | 42 |\n\nГотово",
      ),
    ).toBe('Назва,Ціна\n"Сік, 1 л",42');
    expect(salvageFile("sheet", "Немає таблиці")).toBe("");
    expect(salvageFile("slides", "Ось:\n# А\n1\n## Б\n2\n## В\n3")).toBe(
      "# А\n1\n\n---\n\n## Б\n2\n\n---\n\n## В\n3",
    );
    expect(salvageFile("doc", "short")).toBe("");
  });

  it("names and exports each kind of file in its own format", async () => {
    const { service, library } = setup();
    const sheet = await service.save(1, {
      kind: "sheet",
      title: "Кошторис",
      content: "A,B\n1,=A2*2",
    });
    const slides = await service.save(1, {
      kind: "slides",
      content: "%% theme night\n\n# Море\n\nПідзаголовок",
    });
    expect(slides.title).toBe("Море");
    expect(library.rows.map(({ name }) => name)).toEqual([
      "Кошторис.xlsx",
      "Море.pptx",
    ]);
    await service.rename(1, sheet.id, "Бюджет.xlsx");
    expect((await service.get(1, sheet.id)).title).toBe("Бюджет");
    const xlsx = await service.export(1, sheet.id, "xlsx");
    expect(zipText(xlsx.data, "xl/worksheets/sheet1.xml")).toContain(
      "<f>A2*2</f><v>2</v>",
    );
    const csv = await service.export(1, sheet.id, "csv");
    expect(csv.name).toBe("Бюджет.csv");
    expect(csv.data.toString()).toBe("\ufeffA,B\r\n1,2\r\n");
    const pptx = await service.export(1, slides.id, "pptx");
    expect(zipText(pptx.data, "ppt/slides/slide1.xml")).toContain("Море");
    const pdf = await service.export(1, slides.id, "pdf");
    expect(pdf.data.subarray(0, 5).toString()).toBe("%PDF-");
    await expect(service.export(1, sheet.id, "docx")).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it("creates the file, its first version and the library entry together", async () => {
    const { service, versions, library } = setup();
    const file = await service.save(1, {
      kind: "doc",
      content: "# Звіт: 1/2\n\nТекст",
      conversationId: 5,
    });
    expect(file).toMatchObject({ title: "Звіт: 1/2", revision: 1 });
    expect(versions.rows).toHaveLength(1);
    expect(library.rows[0]).toMatchObject({
      userId: 1,
      name: "Звіт 1 2.pdf",
      type: "document",
      conversationId: 5,
    });
    expect(artifactIdOf(library.rows[0].url as string)).toBe(file.id);
  });

  it("never shows or changes a file of another person", async () => {
    const { service } = setup();
    const { id } = await service.save(1, { kind: "doc", content: "a" });
    const denied = [
      service.get(2, id),
      service.save(2, { id, content: "b", revision: 1 }),
      service.versions(2, id),
      service.version(2, id, 1),
      service.export(2, id, "pdf"),
      service.remove(2, id),
      service.open(2, 6, id),
      service.save(1, { kind: "doc", content: "a", conversationId: 6 }),
    ];
    for (const attempt of denied)
      await expect(attempt).rejects.toBeInstanceOf(NotFoundException);
  });

  it("joins quick edits, keeps the agent's step apart and stops stale saves", async () => {
    const { service, versions } = setup();
    const { id } = await service.save(1, { kind: "doc", content: "a" });
    await service.save(1, { id, content: "ab", revision: 1 });
    expect(versions.rows).toHaveLength(1);
    await service.fromAgent(
      1,
      5,
      { action: "rewrite", id, title: "" },
      "agent",
      true,
    );
    const after = await service.save(1, { id, content: "mine", revision: 3 });
    expect(after.revision).toBe(4);
    const { items } = await service.versions(1, id);
    expect(items.map(({ revision, author }) => [revision, author])).toEqual([
      [4, "user"],
      [3, "agent"],
      [2, "user"],
    ]);
    expect((await service.version(1, id, 2)).content).toBe("ab");
    await expect(
      service.save(1, { id, content: "late", revision: 1 }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("does not overwrite a file with an unfinished answer", async () => {
    const { service } = setup();
    const { id } = await service.save(1, { kind: "doc", content: "whole" });
    const target = { action: "rewrite", id, title: "" } as const;
    expect(await service.fromAgent(1, 5, target, "wh", false)).toBeNull();
    expect((await service.get(1, id)).content).toBe("whole");
  });

  it("renames, deletes and restores the library entry with the file", async () => {
    const { service, library, versions } = setup();
    const { id } = await service.save(1, { kind: "doc", content: "a" });
    await service.rename(1, id, "Нова назва.pdf");
    expect((await service.get(1, id)).title).toBe("Нова назва");
    expect(library.rows[0].name).toBe("Нова назва.pdf");
    await service.remove(1, id);
    await expect(service.get(1, id)).rejects.toBeInstanceOf(NotFoundException);
    expect(library.rows[0].deletedAt).toBeInstanceOf(Date);
    await service.restore(1, id);
    expect((await service.get(1, id)).content).toBe("a");
    expect(library.rows[0].deletedAt).toBeNull();
    await service.remove(1, id);
    await service.purge(1, id);
    expect([library.rows, versions.rows]).toEqual([[], []]);
  });

  it("rejects wrong input", async () => {
    const { service } = setup();
    for (const input of [
      { kind: "exe", content: "a" },
      { kind: "doc" },
      { kind: "doc", content: "a".repeat(600_001) },
    ])
      await expect(service.save(1, input)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    await expect(
      service.addImage(1, { data: Buffer.from("<svg/>").toString("base64") }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe("document rendering", () => {
  const source = `<h1 align="center">Робота</h1>
<p align="right">Група: ____ і ____</p>
\\pagebreak

## Мета & <завдання>

Текст **жирний** з $\\frac{a}{b}$ і \`x|y\`.

1. один
   - вкладений
2. два

- [x] готово

| a | b |
|---|--:|
| $|x|$ | 2 |

$$\\sum_{i=1}^n i$$

$$\\badcommand{$$`;

  it("reads blocks, blanks, tables and nested lists", () => {
    const { blocks } = readDocument(source);
    expect(blocks.map((block) => block.kind)).toEqual([
      "heading",
      "text",
      "page",
      "heading",
      "text",
      "list",
      "list",
      "table",
      "math",
      "math",
    ]);
    expect(blocks[1]).toMatchObject({
      align: "right",
      inlines: [{ text: "Група: ____ і ____" }],
    });
    expect(blocks[5]).toMatchObject({
      ordered: true,
      items: [{ blocks: [{ kind: "text" }, { kind: "list" }] }, {}],
    });
    expect(blocks[7]).toMatchObject({
      rows: [{}, [[{ kind: "math", tex: "|x|" }], [{ text: "2" }]]],
    });
    expect(titleGroups(blocks)).toEqual([1]);
    expect(titleFrom(source)).toBe("Робота");
  });

  it("builds a PDF and a Word file, a broken formula included", async () => {
    const { blocks } = readDocument(source);
    const input = { title: "Робота", blocks, pictures: new Map() };
    const pdf = await renderPdf(input);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    const word = zipText(renderDocx(input), "word/document.xml");
    expect(word).toContain("Мета &amp; &lt;завдання&gt;");
    expect(word).toContain("<m:f>");
    expect(word).toContain("<m:nary>");
    expect(word).toContain("\\badcommand{");
  });

  it("finishes on long tables, endless words and deep nesting", async () => {
    const wild = [
      "a".repeat(5_000),
      `| a | b |\n|---|---|\n| ${"слово ".repeat(3_000)} | ${"b".repeat(900)} |`,
      `${"> ".repeat(60)}deep`,
      Array.from({ length: 40 }, (_, n) => `${"  ".repeat(n)}- x`).join("\n"),
      "*".repeat(3_000),
      "[".repeat(3_000),
      "$".repeat(301),
      "<b>".repeat(1_000),
    ].join("\n\n");
    const { blocks } = readDocument(wild);
    const input = { title: "x", blocks, pictures: new Map() };
    const start = Date.now();
    await renderPdf(input);
    renderDocx(input);
    expect(Date.now() - start).toBeLessThan(15_000);
  });
});
