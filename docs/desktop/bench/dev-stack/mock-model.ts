type Message = { role: string; content: unknown };

const text = (content: unknown): string =>
  typeof content === "string" ? content : JSON.stringify(content);

const markdown = `Вот короткий разбор.

## Что изменилось

- Поток приходит **по частям** и остаётся читаемым.
- Ссылка на [документацию](https://genyxo.com/docs) открывается в браузере.

\`\`\`ts
export function total(items: readonly number[]): number {
  return items.reduce((sum, item) => sum + item, 0);
}
\`\`\`

| Шаг | Статус |
| --- | --- |
| Сборка | Готово |
| Тесты | Пройдены |

1. Проверьте результат.
2. Продолжите диалог.`;

const action = (value: object) =>
  "```genyxo-action\n" + JSON.stringify(value, null, 2) + "\n```";

export function mockReply(messages: readonly Message[]): string {
  const last = text(messages.at(-1)?.content ?? "");
  const all = messages.map((message) => text(message.content)).join("\n");
  if (all.includes("genyxo-action")) {
    if (/"tool":\s*"edit"[^]*"status"/.test(last) || last.includes("edit: "))
      return "Готово. Функция `sum` теперь складывает числа, изменение записано в `src/sum.ts`.";
    if (last.includes("read: src/sum.ts"))
      return (
        "В функции перепутан знак. Предлагаю правку.\n\n" +
        action({
          tool: "edit",
          path: "src/sum.ts",
          search: "return a - b;",
          replace: "return a + b;",
        })
      );
    return (
      "Сначала прочитаю файл.\n\n" +
      action({ tool: "read", path: "src/sum.ts" })
    );
  }
  if (last.includes("длинный")) return Array(20).fill(markdown).join("\n\n");
  return markdown;
}

const heard = new Map<string, number>();

export async function mockHearing(
  body: string,
  signal: AbortSignal | null | undefined,
): Promise<Response> {
  const data = /"data":"([^"]*)"/.exec(body)?.[1] ?? "";
  const [spoken = "", rule = ""] = Buffer.from(data.slice(0, 400), "base64")
    .toString("utf8")
    .split("|");
  const calls = (heard.get(spoken) ?? 0) + 1;
  heard.set(spoken, calls);
  console.log(`heard ${spoken}`);
  const [kind, amount = "0"] = rule.split(":");
  if (kind === "slow")
    await new Promise((resolve) => setTimeout(resolve, Number(amount)));
  signal?.throwIfAborted();
  if (kind === "fail" && calls <= Number(amount))
    return Response.json({ error: { message: "mock" } }, { status: 503 });
  const text = JSON.stringify({
    text: kind === "silent" ? "" : spoken || "Проверка записи.",
    language: "ru",
  });
  return Response.json({ candidates: [{ content: { parts: [{ text }] } }] });
}
