import {
  closePlan,
  needsPlan,
  offeredPlan,
  readSteps,
  withoutProgress,
} from "./plan-first";

const plan = (...steps: string[]) =>
  `Ось план.\n\n\`\`\`genyxo-plan\n${JSON.stringify({ steps })}\n\`\`\``;

describe("plan first", () => {
  it.each([
    "Сделай сайт для кофейни",
    "сделай мне красивый современный сайт",
    "Зроби презентацію про космос на 10 слайдів",
    "Напиши реферат про Вторую мировую войну",
    "Build me a full CRM for a dental clinic",
    "Can you create a presentation about bees?",
    "Erstelle eine Präsentation über Bienen",
    "Crea una página web para mi bar",
    "1. Сделай меню\n2. Напиши тексты\n3. Создай логотип",
  ])("plans %s", (text) => expect(needsPlan(text)).toBe(true));

  it.each([
    "Привет",
    "Как сделать сайт?",
    "How do I build a website?",
    "Напиши письмо про сайт",
    "Create a logo for my website",
    "Сделай простой сайт-визитку",
    "Сделай сайт сразу, без плана",
    "Write a short report on sales",
    "Напиши функцию, которая складывает числа",
    "Переведи отчёт на английский",
  ])("answers %s at once", (text) => expect(needsPlan(text)).toBe(false));

  it("reads the steps of the last plan", () => {
    expect(readSteps(plan("One", " Two ", ""))).toEqual(["One", "Two"]);
    expect(readSteps("```genyxo-plan\n{broken\n```")).toEqual([]);
    expect(readSteps("No plan here")).toEqual([]);
  });

  it("keeps progress marks out of files", () => {
    const text = 'A\n\n```genyxo-plan\n{"done": 1}\n```\n\nB';
    expect(withoutProgress(text)).toBe("A\n\nB");
    expect(withoutProgress(plan("One"))).toBe(plan("One"));
  });

  it("plans a whole system but not a system prompt or equations", () => {
    expect(needsPlan("Design and implement a full booking system")).toBe(true);
    expect(needsPlan("Создай систему бронирования для отеля")).toBe(true);
    expect(needsPlan("Write a system prompt for a cook")).toBe(false);
    expect(needsPlan("Напиши систему уравнений для задачи")).toBe(false);
  });

  it("closes a plan the model left open after the file", () => {
    const start = '```genyxo-plan\n{"done": 0}\n```';
    expect(closePlan(start, 3)).toContain('{"done": 3}');
    expect(closePlan(start.replace("0", "3"), 3)).toBe("");
  });

  it("keeps the task through changes of the plan", () => {
    const history = [
      { sender: "user", content: "Hi" },
      { sender: "bot", content: "Hello" },
      { sender: "user", content: "Build a website" },
      { sender: "bot", content: plan("One") },
      { sender: "user", content: "Add a blog" },
      { sender: "bot", content: plan("One", "Blog") },
    ];
    expect(offeredPlan(history)).toEqual({
      steps: ["One", "Blog"],
      task: "Build a website\nAdd a blog",
    });
    expect(offeredPlan(history.slice(0, 2))).toBeNull();
    expect(offeredPlan(history.slice(0, 5))).toBeNull();
  });
});
