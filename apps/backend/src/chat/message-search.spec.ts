import { DataSource } from "typeorm";
import { Conversation } from "./conversation.entity";
import { Message } from "./message.entity";
import { matchingMessages, searchWords } from "./message-search";
import { User } from "../users/user.entity";
import { ChatProject, projectFileList } from "./project.entity";

describe("message search", () => {
  it("uses the index only for words it can hold", () => {
    expect(searchWords("The Stripe plan")).toEqual(["stripe", "plan"]);
    expect(searchWords("оплата заказа")).toEqual(["оплата", "заказа"]);
    expect(searchWords("ab")).toBeNull();
    expect(searchWords("the for")).toBeNull();
    expect(searchWords("foo_bar")).toBeNull();
    expect(searchWords("会議の予定")).toBeNull();
  });

  it.each(["mysql", "postgres"] as const)(
    "asks %s through its own full-text index with bound values",
    async (type) => {
      const source = new DataSource({
        type: "mysql",
        database: "test",
        entities: [`${__dirname}/../**/*.entity.ts`],
      });
      await (
        source as unknown as { buildMetadatas(): Promise<void> }
      ).buildMetadatas();
      Object.assign(source, { options: { ...source.options, type } });
      const [sql, values] = matchingMessages(
        source.getRepository(Message),
        7,
        ["stripe", "plan"],
        "all",
      ).getQueryAndParameters();
      expect(sql).toContain(
        type === "mysql"
          ? "AGAINST (? IN BOOLEAN MODE)"
          : "@@ to_tsquery('simple', ?)",
      );
      expect(sql).toContain(
        type === "mysql"
          ? "MATCH(`found`.`content`)"
          : "to_tsvector('simple', left(`found`.`content`, 200000))",
      );
      expect(values).toEqual([
        7,
        type === "mysql" ? "+stripe* +plan*" : "stripe:* & plan:*",
      ]);
      expect(
        source.getRepository(Conversation).createQueryBuilder("c").getQuery(),
      ).toMatch(/deletedAt.{1,3}IS NULL/);
      expect(
        source
          .getRepository(Message)
          .createQueryBuilder("m")
          .innerJoin("m.conversation", "c")
          .getQuery(),
      ).toMatch(/c.{1,3}deletedAt.{1,3}IS NULL/);
      expect(source.hasMetadata(User)).toBe(true);
    },
  );

  it("keeps a short description of project files beside their bodies", () => {
    const project = Object.assign(new ChatProject(), {
      files: [
        {
          id: "1",
          name: "a.txt",
          mime_type: "text/plain",
          size: 4,
          data: "dGV4dA==",
          extracted_text: "text",
        },
      ],
    });
    project.describeFiles();
    expect(project.fileList).toEqual([
      { id: "1", name: "a.txt", mime_type: "text/plain", size: 4 },
    ]);
    expect(projectFileList(null)).toEqual([]);
  });
});
