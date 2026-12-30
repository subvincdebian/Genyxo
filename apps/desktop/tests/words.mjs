import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ts = createRequire(import.meta.url)("typescript");
const source = fileURLToPath(new URL("../src/", import.meta.url));
const tree = (file) =>
  ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
const panel = fileURLToPath(new URL("../extension/src/", import.meta.url));
const files = [
  path.join(source, "workspace", "boot.tsx"),
  path.join(panel, "panel", "main.tsx"),
];
for (const file of files)
  for (const { fileName } of ts.preProcessFile(readFileSync(file, "utf8"))
    .importedFiles) {
    if (!fileName.startsWith(".")) continue;
    const base = path.resolve(path.dirname(file), fileName);
    const found = [base, `${base}.ts`, `${base}.tsx`].find(
      (name) => /\.tsx?$/.test(name) && existsSync(name),
    );
    if ((found?.startsWith(source) || found?.startsWith(panel)) && !files.includes(found)) files.push(found);
  }
const shared = (file, pattern) =>
  [
    ...readFileSync(
      new URL(`../../web/src/fsd/shared/lib/${file}`, import.meta.url),
      "utf8",
    ).matchAll(pattern),
  ].map(([, text]) => text);
const cyrillic = /[а-яё]/i;

export function appWords() {
  const found = new Set([
    ...shared("voice-catalog.ts", /tone: "([^"]+)"/g),
    ...shared("interaction-settings.ts", /title: "([^"]+)"/g),
    ...shared("pets.ts", /description: "([^"]+)"/g),
  ]);
  const pattern = (node) => {
    if (ts.isStringLiteralLike(node)) return [node.text];
    if (ts.isTemplateExpression(node))
      return [
        node.head.text +
          node.templateSpans
            .map((span, index) => `{${index}}${span.literal.text}`)
            .join(""),
      ];
    if (ts.isConditionalExpression(node))
      return [...pattern(node.whenTrue), ...pattern(node.whenFalse)];
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node))
      return pattern(node.expression);
    return [];
  };
  const pair = (left, right) => {
    const english = pattern(left);
    const russian = pattern(right);
    if (
      english.length &&
      russian.some((text) => cyrillic.test(text)) &&
      !english.some((text) => cyrillic.test(text))
    )
      for (const text of english) if (/[a-z]/i.test(text)) found.add(text);
  };
  for (const file of files) {
    const visit = (node) => {
      if (ts.isCallExpression(node) && node.arguments.length >= 2) {
        if (ts.isIdentifier(node.expression) && node.expression.text === "t")
          for (const text of pattern(node.arguments[0])) {
            if (/[a-z]/i.test(text)) found.add(text);
          }
        else
          for (let at = 0; at + 1 < node.arguments.length; at += 1)
            pair(node.arguments[at], node.arguments[at + 1]);
      }
      if (ts.isArrayLiteralExpression(node))
        for (let at = 0; at + 1 < node.elements.length; at += 1)
          pair(node.elements[at], node.elements[at + 1]);
      if (ts.isObjectLiteralExpression(node)) {
        const value = (name) =>
          node.properties.find(
            (item) =>
              ts.isPropertyAssignment(item) && item.name.getText() === name,
          )?.initializer;
        const [en, ru] = [value("en"), value("ru")];
        if (en && ru) pair(en, ru);
      }
      ts.forEachChild(node, visit);
    };
    visit(tree(file));
  }
  return [...found].sort((left, right) => left.localeCompare(right, "en"));
}
