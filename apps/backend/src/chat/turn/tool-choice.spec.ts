import { levelOf } from "../routing/difficulty";
import {
  chooseTools,
  moreToolsDeclaration,
  readGroups,
  TOOL_GROUPS,
  type ToolGroup,
} from "./tool-choice";

const all = new Set<ToolGroup>(TOOL_GROUPS);
const choose = (text: string, extra = {}) => [
  ...chooseTools({
    text,
    level: levelOf({ text }),
    available: all,
    ...extra,
  }),
];

const NONE: string[] = [
  "hi",
  "Привет!",
  "Столица Франции?",
  "What is the capital of Peru?",
  "Сколько будет 17 умножить на 3?",
  "Who wrote Hamlet?",
  "Чому небо синє?",
  "Translate 'good morning' into Polish",
  "Was ist Photosynthese?",
  "Que significa carpe diem?",
  "Qu'est-ce qu'un atome ?",
  "thanks",
];
const NEEDS: [string, ToolGroup][] = [
  ["What is the latest news about Mars?", "web"],
  ["Найди отзывы на iPhone 18", "web"],
  ["Скільки коштує PlayStation 6?", "web"],
  ["Open https://example.com", "web"],
  ["Aktuelle Nachrichten?", "web"],
  ["Какая погода в Киеве?", "live"],
  ["Курс доллара", "live"],
  ["bitcoin price", "live"],
  ["What time is it in Tokyo?", "live"],
  ["Météo à Paris", "live"],
  ["Нарисуй кота", "media"],
  ["Намалюй логотип", "media"],
  ["Make a short video of a wave", "media"],
  ["Dibuja un gato", "media"],
  ["Remember that I am vegan", "memory"],
  ["Запомни: я работаю врачом", "memory"],
  ["Мене звати Оля", "memory"],
  ["What did we decide last week?", "recall"],
  ["Что мы решили в прошлый раз?", "recall"],
  ["Remind me tomorrow at 9", "tasks"],
  ["Нагадай через 5 хвилин", "tasks"],
  ["Каждое утро присылай погоду", "tasks"],
  ["Rappelle-moi demain", "tasks"],
  ["Посчитай средний чек", "code"],
  ["1234 * 5678", "code"],
  ["Plot sin(x)", "code"],
  ["Проверь почту", "plugins"],
  ["Що в календарі?", "plugins"],
  ["Show my open pull requests", "plugins"],
  ["What is in my Notion?", "plugins"],
];

describe("tool choice", () => {
  it.each(NONE)("sends no tools for %j", (text) =>
    expect(choose(text)).toEqual([]),
  );
  it.each(NEEDS)("%j brings %s", (text, group) =>
    expect(choose(text)).toContain(group),
  );

  it("keeps what the last answer used and what a short follow-up is about", () => {
    expect(
      choose("а завтра?", {
        previous: {
          question: "Какая погода в Киеве?",
          answer: "```genyxo-weather\n{}\n```",
        },
      }),
    ).toContain("live");
    expect(
      choose("make it brighter", {
        previous: { answer: "![cat](/api/chat/media/1)" },
      }),
    ).toContain("media");
  });

  it("gives everything when asked and only what is available", () => {
    expect(choose("hi", { everything: true })).toHaveLength(all.size);
    expect(
      choose("Нарисуй кота", { available: new Set<ToolGroup>(["web"]) }),
    ).toEqual([]);
  });

  it("offers the rest through one small tool", () => {
    const left: ToolGroup[] = ["web", "plugins"];
    const tool = moreToolsDeclaration(left, ["Gmail"]);
    expect(tool.description).toContain("Gmail");
    expect(tool.parameters.properties.groups.items.enum).toEqual(left);
    expect(readGroups({ groups: ["plugins", "media"] }, left)).toEqual([
      "plugins",
    ]);
    expect(readGroups({ groups: "web" }, left)).toEqual(["web"]);
    expect(readGroups(null, left)).toEqual([]);
  });
});
