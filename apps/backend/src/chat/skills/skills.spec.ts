import type { ConfigService } from "@nestjs/config";
import type { Repository } from "typeorm";
import type { WorkspaceRecord } from "../workspace/workspace-record.entity";
import { packSkill, parseGithubLink, readFrontmatter } from "./skill-source";
import { runSkillTool, skillsPrompt } from "./skill-tools";
import { SkillsService } from "./skills.service";

type Row = {
  userId: number;
  kind: string;
  recordKey: string;
  data: Record<string, unknown>;
};
const kinds = (kind: unknown): string[] =>
  typeof kind === "string" ? [kind] : (kind as { value: string[] }).value;

class Records {
  rows: Row[] = [];
  private match(where: { userId: number; kind: unknown; recordKey?: string }) {
    return (row: Row) =>
      row.userId === where.userId &&
      kinds(where.kind).includes(row.kind) &&
      (where.recordKey === undefined || row.recordKey === where.recordKey);
  }
  find(input: { where: Parameters<Records["match"]>[0] }) {
    return Promise.resolve(this.rows.filter(this.match(input.where)));
  }
  upsert(rows: Row[]) {
    for (const row of rows) {
      this.rows = this.rows.filter(
        (item) => !this.match({ ...row, kind: row.kind })(item),
      );
      this.rows.push(row);
    }
    return Promise.resolve();
  }
  save(row: Row) {
    return Promise.resolve(row);
  }
  delete(where: Parameters<Records["match"]>[0]) {
    const match = this.match(where);
    this.rows = this.rows.filter((row) => !match(row));
    return Promise.resolve();
  }
}

const markdown = (body = "Do it well") =>
  `---\nname: pdf\ndescription: >\n  Work with\n  PDF files\n---\n${body}`;
const reply = (status: number, body: unknown) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
  });

describe("skills", () => {
  const id = "anthropics/skills/pdf";
  let records: Records;
  let service: SkillsService;
  let skill: string;
  let audits: Response | null;
  let calls: { url: string; headers: Record<string, string> }[];
  const token = process.env.VERCEL_OIDC_TOKEN;
  const realFetch = global.fetch;

  beforeEach(() => {
    process.env.VERCEL_OIDC_TOKEN = "fixture";
    records = new Records();
    service = new SkillsService(
      { get: () => undefined } as unknown as ConfigService,
      records as unknown as Repository<WorkspaceRecord>,
    );
    skill = markdown();
    audits = reply(200, { audits: [{ provider: "Snyk", status: "pass" }] });
    calls = [];
    global.fetch = (url: string, init: RequestInit) => {
      calls.push({ url, headers: init.headers as Record<string, string> });
      if (url.includes("/audit/"))
        return Promise.resolve(audits ? audits.clone() : reply(404, {}));
      if (url.includes("/commits/"))
        return Promise.resolve(reply(200, "a".repeat(40)));
      if (url.includes("/git/trees/"))
        return Promise.resolve(
          reply(200, {
            tree: ["one/SKILL.md", "two/SKILL.md", "two/run.sh"].map(
              (path) => ({ path, type: "blob", size: 10 }),
            ),
          }),
        );
      if (url.startsWith("https://raw.githubusercontent.com/"))
        return Promise.resolve(reply(200, skill));
      if (url.includes("?view="))
        return Promise.resolve(
          reply(200, {
            data: [
              { id, name: "pdf", source: "anthropics/skills", installs: 5 },
              { id: "../../secret", name: "bad" },
            ],
            pagination: { hasMore: true },
          }),
        );
      return Promise.resolve(
        reply(200, {
          installs: 5,
          files: [
            { path: "SKILL.md", contents: skill },
            { path: "guide.md", contents: "Guide" },
          ],
        }),
      );
    };
  });
  afterAll(() => {
    global.fetch = realFetch;
    if (token === undefined) delete process.env.VERCEL_OIDC_TOKEN;
    else process.env.VERCEL_OIDC_TOKEN = token;
  });

  const add = async (userId = 1, accepted = false) => {
    const detail = await service.detail(userId, { id });
    if ("choices" in detail) throw new Error("unexpected choices");
    return service.install(userId, { id, hash: detail.hash, accepted });
  };

  it("lists valid directory skills and marks the ones a user added", async () => {
    await add();
    const page = await service.catalog(1, {});
    expect(page).toEqual({
      items: [expect.objectContaining({ id, installed: true })],
      hasMore: true,
    });
    expect((await service.catalog(2, {})).items[0].installed).toBe(false);
    expect(calls.filter(({ url }) => url.includes("?view="))).toHaveLength(1);
  });

  it("keeps skills private to their owner and stays idempotent", async () => {
    await add();
    await add();
    expect(records.rows).toHaveLength(2);
    expect(await service.installed(2)).toEqual([]);
    expect(await service.open(2, id)).toBeNull();
    await service.remove(2, id);
    expect(await service.installed(1)).toHaveLength(1);
    await expect(service.setEnabled(2, id, false)).rejects.toThrow("not found");
    await service.remove(1, id);
    expect(records.rows).toEqual([]);
  });

  it("refuses dangerous skills even when the user accepts", async () => {
    audits = reply(200, {
      audits: [
        { provider: "Snyk", status: "pass" },
        { provider: "Socket", status: "fail" },
      ],
    });
    await expect(add(1, true)).rejects.toThrow("dangerous");
    expect(records.rows).toEqual([]);
  });

  it("needs consent for unchecked skills and fails closed on audit errors", async () => {
    audits = null;
    await expect(add()).rejects.toThrow("Confirm that you trust");
    await expect(add(1, true)).resolves.toMatchObject({ safety: "unchecked" });
    const { hash } = records.rows[0].data as { hash: string };
    audits = reply(500, {});
    await expect(
      service.install(2, { id, hash, accepted: true }),
    ).rejects.toThrow("did not respond");
  });

  it("installs only the text the user saw and offers updates", async () => {
    const seen = await service.detail(1, { id });
    if ("choices" in seen) throw new Error("unexpected choices");
    await add();
    await service.setEnabled(1, id, false);
    skill = markdown("Changed");
    await expect(service.install(1, { id, hash: seen.hash })).rejects.toThrow(
      "changed",
    );
    expect(await service.detail(1, { id })).toMatchObject({
      updateAvailable: true,
    });
    await expect(add()).resolves.toMatchObject({ enabled: false });
  });

  it("shows the saved copy when the source is gone", async () => {
    await add();
    global.fetch = () => Promise.reject(new Error("offline"));
    expect(await service.detail(1, { id })).toMatchObject({
      installed: true,
      updateAvailable: false,
      text: skill,
    });
    await expect(service.detail(2, { id })).rejects.toThrow("did not respond");
  });

  it("reports a directory that is not enabled", async () => {
    delete process.env.VERCEL_OIDC_TOKEN;
    await expect(service.catalog(1, {})).rejects.toMatchObject({ status: 503 });
    expect(calls).toEqual([]);
  });

  it("adds from GitHub, asks which skill and never sends the directory token", async () => {
    const found = await service.detail(1, { link: "github.com/a/b" });
    expect(found).toMatchObject({
      choices: [{ name: "one" }, { id: "github:a/b@HEAD/two", name: "two" }],
    });
    expect(
      await service.detail(1, { id: "github:a/b@HEAD/two" }),
    ).toMatchObject({ name: "pdf", partial: true });
    for (const { url, headers } of calls.filter(
      (call) => !call.url.startsWith("https://skills.sh/"),
    )) {
      expect(url).toMatch(/^https:\/\/(api|raw)\.github/);
      expect(headers.Authorization).toBeUndefined();
    }
  });

  it.each([
    "https://evil.test/a/b",
    "https://github.com.evil.test/a/b",
    "https://github.com/a",
    "https://github.com/a/b/issues/1",
    "https://github.com/a/b/tree/main/x%2F..%2Fy",
  ])("rejects the link %s", (link) => {
    expect(() => parseGithubLink(link)).toThrow("public GitHub repository");
  });

  it("reads folded and quoted descriptions", () => {
    expect(readFrontmatter(markdown())).toEqual({
      name: "pdf",
      description: "Work with PDF files",
    });
    expect(readFrontmatter('---\nname: "a"\n---').name).toBe("a");
  });

  it("marks scripts and oversized files as partial", () => {
    const pack = (path: string, contents: string) =>
      packSkill({ id, source: "", url: "", installs: null }, "pdf", [
        { path: "SKILL.md", contents: skill },
        { path, contents },
      ]);
    expect(pack("guide.md", "x").partial).toBe(false);
    expect(pack("run.py", "x").partial).toBe(true);
    expect(pack("big.md", "x".repeat(100_001)).files).toHaveLength(1);
  });

  it("lets the model read enabled skills only", async () => {
    await add();
    const active = await service.active(1);
    expect(skillsPrompt(active)).toContain("- pdf: Work with PDF files");
    expect(await runSkillTool(service, 1, active, { skill: "PDF" })).toEqual({
      skill: "pdf",
      file: "SKILL.md",
      content: skill,
      files: ["guide.md"],
    });
    expect(
      await runSkillTool(service, 1, active, {
        skill: "pdf",
        file: "guide.md",
      }),
    ).toMatchObject({ content: "Guide" });
    expect(
      await runSkillTool(service, 1, active, { skill: "other" }),
    ).toHaveProperty("error");
    await service.setEnabled(1, id, false);
    expect(await service.active(1)).toEqual([]);
    expect(
      await runSkillTool(service, 1, active, { skill: "pdf" }),
    ).toHaveProperty("error");
  });
});
