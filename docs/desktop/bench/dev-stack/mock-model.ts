type Message = { role: string; content: unknown };

const text = (content: unknown): string =>
  typeof content === "string" ? content : JSON.stringify(content);

const markdown = `Here is a short breakdown.

## What changed

- The stream arrives **in parts** and stays readable.
- The link to the [documentation](https://genyxo.com/docs) opens in the browser.

\`\`\`ts
export function total(items: readonly number[]): number {
  return items.reduce((sum, item) => sum + item, 0);
}
\`\`\`

| Step | Status |
| --- | --- |
| Build | Done |
| Tests | Passed |

1. Check the result.
2. Continue the conversation.`;

const action = (value: object) =>
  "```genyxo-action\n" + JSON.stringify(value, null, 2) + "\n```";

export function mockReply(messages: readonly Message[]): string {
  const last = text(messages.at(-1)?.content ?? "");
  const all = messages.map((message) => text(message.content)).join("\n");
  if (all.includes("genyxo-action")) {
    if (/"tool":\s*"edit"[^]*"status"/.test(last) || last.includes("edit: "))
      return "Done. The `sum` function now adds the numbers, the change is written to `src/sum.ts`.";
    if (last.includes("read: src/sum.ts"))
      return (
        "The sign in the function is wrong. I suggest an edit.\n\n" +
        action({
          tool: "edit",
          path: "src/sum.ts",
          search: "return a - b;",
          replace: "return a + b;",
        })
      );
    return (
      "First I will read the file.\n\n" +
      action({ tool: "read", path: "src/sum.ts" })
    );
  }
  if (last.includes("long")) return Array(20).fill(markdown).join("\n\n");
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
    text: kind === "silent" ? "" : spoken || "Recording check.",
    language: "en",
  });
  return Response.json({ candidates: [{ content: { parts: [{ text }] } }] });
}
