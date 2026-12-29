import { answerPreview } from "../chat/scheduled/scheduled.service";
import { describeTaskFences } from "../chat/scheduled/task-tools";
import { checkableText } from "../chat/fact-check/fact-check.service";
import { detectTextLanguage } from "../chat/language/language";
import { snippetAround } from "../chat/recall/recall";
import { titleFrom } from "../chat/artifacts/artifact-kinds";
import { htmlToText as pageText } from "../chat/web/web-search.service";
import { htmlToText } from "./html-text";
import {
  dropNestedTags,
  plainLinks,
  removeBlocks,
  replaceCards,
  replaceFences,
  replaceTags,
} from "./plain-text";

describe("plain text helpers", () => {
  it("reads tags, code and cards the way the old expressions did", () => {
    expect(replaceTags("a<b>c</b> 1 < 2", " ")).toBe("a c  1 < 2");
    expect(dropNestedTags("x<scr<script>ipt>y > z")).toBe("xy > z");
    expect(removeBlocks("a<script>1</script>b<scripts>", ["script"])).toBe(
      "a b<scripts>",
    );
    expect(replaceFences("a```x```b```c", " ")).toBe("a b```c");
    expect(replaceFences("a```x```b```c", " ", true)).toBe("a b ");
    expect(plainLinks("![a](b) [c](d)")).toBe("a c");
    expect(
      replaceCards(
        'a\n```genyxo-task\n{"id":1}\n```\nb```genyxo-x',
        (_card, kind, json) => kind + json,
      ),
    ).toBe('a\ntask{"id":1}\nb```genyxo-x');
  });

  it("stays fast on text made to be slow", () => {
    const size = 1_500_000;
    const fill = (part: string) =>
      part.repeat(Math.ceil(size / part.length)).slice(0, size);
    const jobs: Array<() => unknown> = [
      () => pageText(fill("<")),
      () => pageText(fill("<br")),
      () => pageText(fill("<script")),
      () => pageText(`<p>a</p>${fill(" ")}b`),
      () => htmlToText(fill("<")),
      () => htmlToText(fill("<script>")),
      () => htmlToText(fill("<a")),
      () => describeTaskFences(fill("```genyxo-task\n")),
      () => replaceCards(fill("```genyxo-a\n"), () => ""),
      () => answerPreview(fill("[")),
      () => answerPreview(fill("[a](")),
      () => snippetAround(fill("```a"), ["b"]),
      () => checkableText(fill("![")),
      () => detectTextLanguage(fill("```a")),
      () => titleFrom(fill("\n")),
      () => titleFrom(fill("<")),
    ];
    for (const job of jobs) {
      const started = performance.now();
      job();
      expect(performance.now() - started).toBeLessThan(1500);
    }
  });
});
