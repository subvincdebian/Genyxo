import type { Repository, SelectQueryBuilder } from "typeorm";
import { Message } from "./message.entity";

const COMMON = new Set(
  "a about an are as at be by com de en for from how i in is it la of on or that the this to und was what when where who will with www".split(
    " ",
  ),
);

export function searchWords(search: string): string[] | null {
  if (/[_'’]/.test(search)) return null;
  const words = search.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  if (
    words.some((word) =>
      /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u.test(
        word,
      ),
    )
  )
    return null;
  const useful = [
    ...new Set(words.filter((word) => word.length > 2 && !COMMON.has(word))),
  ].slice(0, 12);
  return useful.length ? useful : null;
}

export function matchingMessages(
  messages: Repository<Message>,
  userId: number,
  words: readonly string[],
  mode: "all" | "any",
): SelectQueryBuilder<Message> {
  const postgres = messages.manager.connection.options.type === "postgres";
  const query = words
    .map((word) =>
      postgres ? `${word}:*` : `${mode === "all" ? "+" : ""}${word}*`,
    )
    .join(postgres ? (mode === "all" ? " & " : " | ") : " ");
  return messages
    .createQueryBuilder("found")
    .where("found.userId = :searchUserId", { searchUserId: userId })
    .andWhere(
      postgres
        ? "to_tsvector('simple', left(found.content, 200000)) @@ to_tsquery('simple', :searchWords)"
        : "MATCH(found.content) AGAINST (:searchWords IN BOOLEAN MODE)",
      { searchWords: query },
    );
}
