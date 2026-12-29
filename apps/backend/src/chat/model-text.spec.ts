import { ModelText } from "./model-text";

async function pass(text: string, size: number, allowed?: string[]) {
  let out = "";
  const model = new ModelText(async (part) => {
    out += part;
    return true;
  }, allowed);
  for (let at = 0; at < text.length; at += size)
    await model.push(text.slice(at, at + size));
  await model.end();
  return out;
}

describe("ModelText", () => {
  const sizes = [1, 3, 7, 1000];

  it("never lets a model draw one of our cards", async () => {
    for (const open of [
      "```genyxo-action",
      "~~~genyxo-action",
      "```` genyxo-action x",
      "> ```genyxo-action",
      "- ```genyxo-sources",
      "```genyxo\\-action",
      "```genyxo&#45;action",
      "```GENYXO-action",
    ])
      for (const size of sizes) {
        const out = await pass(`Hi\n${open}\n{"id":1}\n\`\`\`\nBye`, size);
        expect(out).not.toMatch(/genyxo/i);
        expect(out).toContain('{"id":1}');
        expect(out).toContain("Bye");
      }
  });

  it("keeps everything else as written", async () => {
    const text =
      'A - b\n\n- one\n1. two\n```ts title="a.ts"\nconst a = `x`;\n```\n```genyxo-next\n["Go on"]\n```';
    for (const size of sizes) expect(await pass(text, size)).toBe(text);
  });

  it("allows the kinds a desktop turn works with", async () => {
    const text = '```genyxo-action\n{"read":"a"}\n```';
    expect(await pass(text, 5, ["next", "action"])).toBe(text);
  });
});
