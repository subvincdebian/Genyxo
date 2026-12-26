import type { GrammarState, HighlighterCore, ThemeRegistration } from "shiki";
import { languageId } from "./code-info";
import { highlight } from "./highlight";

export type Kind =
  | "plain"
  | "comment"
  | "string"
  | "number"
  | "keyword"
  | "function"
  | "type"
  | "property"
  | "quiet"
  | "add"
  | "remove";
export type Piece = Readonly<{ kind: Kind; text: string }>;
export type Line = readonly Piece[];

const grammars = {
  bash: () => import("shiki/langs/bash.mjs"),
  bat: () => import("shiki/langs/bat.mjs"),
  c: () => import("shiki/langs/c.mjs"),
  cpp: () => import("shiki/langs/cpp.mjs"),
  csharp: () => import("shiki/langs/csharp.mjs"),
  css: () => import("shiki/langs/css.mjs"),
  dart: () => import("shiki/langs/dart.mjs"),
  docker: () => import("shiki/langs/docker.mjs"),
  elixir: () => import("shiki/langs/elixir.mjs"),
  go: () => import("shiki/langs/go.mjs"),
  graphql: () => import("shiki/langs/graphql.mjs"),
  haskell: () => import("shiki/langs/haskell.mjs"),
  html: () => import("shiki/langs/html.mjs"),
  http: () => import("shiki/langs/http.mjs"),
  ini: () => import("shiki/langs/ini.mjs"),
  java: () => import("shiki/langs/java.mjs"),
  javascript: () => import("shiki/langs/javascript.mjs"),
  json: () => import("shiki/langs/jsonc.mjs"),
  jsx: () => import("shiki/langs/jsx.mjs"),
  julia: () => import("shiki/langs/julia.mjs"),
  kotlin: () => import("shiki/langs/kotlin.mjs"),
  latex: () => import("shiki/langs/latex.mjs"),
  less: () => import("shiki/langs/less.mjs"),
  lua: () => import("shiki/langs/lua.mjs"),
  make: () => import("shiki/langs/make.mjs"),
  markdown: () => import("shiki/langs/markdown.mjs"),
  matlab: () => import("shiki/langs/matlab.mjs"),
  nginx: () => import("shiki/langs/nginx.mjs"),
  "objective-c": () => import("shiki/langs/objective-c.mjs"),
  perl: () => import("shiki/langs/perl.mjs"),
  php: () => import("shiki/langs/php.mjs"),
  powershell: () => import("shiki/langs/powershell.mjs"),
  prisma: () => import("shiki/langs/prisma.mjs"),
  proto: () => import("shiki/langs/proto.mjs"),
  python: () => import("shiki/langs/python.mjs"),
  r: () => import("shiki/langs/r.mjs"),
  regex: () => import("shiki/langs/regex.mjs"),
  ruby: () => import("shiki/langs/ruby.mjs"),
  rust: () => import("shiki/langs/rust.mjs"),
  scala: () => import("shiki/langs/scala.mjs"),
  scss: () => import("shiki/langs/scss.mjs"),
  solidity: () => import("shiki/langs/solidity.mjs"),
  sql: () => import("shiki/langs/sql.mjs"),
  svelte: () => import("shiki/langs/svelte.mjs"),
  swift: () => import("shiki/langs/swift.mjs"),
  terraform: () => import("shiki/langs/terraform.mjs"),
  toml: () => import("shiki/langs/toml.mjs"),
  tsx: () => import("shiki/langs/tsx.mjs"),
  typescript: () => import("shiki/langs/typescript.mjs"),
  vue: () => import("shiki/langs/vue.mjs"),
  xml: () => import("shiki/langs/xml.mjs"),
  yaml: () => import("shiki/langs/yaml.mjs"),
  zig: () => import("shiki/langs/zig.mjs"),
} as const;
type Grammar = keyof typeof grammars;

const scopes: readonly (readonly [Kind, readonly string[]])[] = [
  ["quiet", ["punctuation", "meta.brace", "keyword.operator"]],
  [
    "property",
    [
      "variable.other.property",
      "support.type.property-name",
      "entity.other.attribute-name",
      "meta.object-literal.key",
      "variable.parameter",
      "entity.name.tag.yaml",
      "variable.other.object.property",
      "support.variable.property",
      "support.type.vendored.property-name",
      "keyword.other.definition.ini",
    ],
  ],
  [
    "string",
    [
      "string",
      "markup.inline.raw",
      "punctuation.definition.string",
      "constant.other.symbol",
      "markup.underline.link",
    ],
  ],
  [
    "property",
    [
      "string.regexp",
      "constant.character.escape",
      "support.type.property-name.json",
      "string.quoted.double.json support.type.property-name.json",
      "punctuation.support.type.property-name",
    ],
  ],
  [
    "number",
    [
      "constant.numeric",
      "constant.language",
      "support.constant",
      "constant.other.color",
      "keyword.other.unit",
      "variable.other.constant",
      "variable.language",
    ],
  ],
  [
    "keyword",
    [
      "keyword",
      "storage",
      "keyword.operator.new",
      "keyword.operator.expression",
      "keyword.operator.logical.python",
      "keyword.operator.word",
      "markup.heading",
      "entity.name.section",
      "punctuation.definition.template-expression",
    ],
  ],
  [
    "function",
    [
      "entity.name.function",
      "support.function",
      "meta.function-call.generic",
      "variable.function",
      "entity.name.command",
      "support.function.builtin",
    ],
  ],
  [
    "type",
    [
      "entity.name.type",
      "entity.name.class",
      "support.type",
      "support.class",
      "entity.other.inherited-class",
      "storage.type.java",
      "storage.type.cs",
      "entity.name.tag",
      "entity.name.namespace",
      "support.class.component",
    ],
  ],
  ["comment", ["comment", "punctuation.definition.comment"]],
  ["add", ["markup.inserted"]],
  ["remove", ["markup.deleted"]],
];
const kinds: readonly Kind[] = [
  "plain",
  ...new Set(scopes.map(([kind]) => kind)),
];
const colorOf = (kind: Kind) =>
  `#0000${kinds.indexOf(kind).toString(16).padStart(2, "0")}`;
const theme: ThemeRegistration = {
  name: "genyxo",
  type: "dark",
  fg: colorOf("plain"),
  bg: "#ffffff",
  settings: scopes.map(([kind, scope]) => ({
    scope: [...scope],
    settings: { foreground: colorOf(kind) },
  })),
};

const sizeLimit = 40_000;
const cacheLimit = 80;
const known = new Map<string, readonly Line[]>();
const ready = new Set<Grammar>();
const pending = new Map<Grammar, Promise<void>>();
const listeners = new Set<() => void>();
let highlighter: HighlighterCore | null = null;
let core: Promise<HighlighterCore> | null = null;
let running: Readonly<{
  grammar: Grammar;
  text: string;
  lines: readonly Line[];
  state: GrammarState | undefined;
}> | null = null;

export const watchGrammars = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const grammarOf = (language: string): Grammar | null => {
  const id = languageId(language);
  return Object.hasOwn(grammars, id) ? (id as Grammar) : null;
};
export const hasGrammar = (grammar: Grammar | null) =>
  grammar !== null && ready.has(grammar);

async function startCore() {
  const [{ createHighlighterCore }, { createJavaScriptRegexEngine }] =
    await Promise.all([
      import("shiki/core"),
      import("shiki/engine/javascript"),
    ]);
  return createHighlighterCore({
    themes: [theme],
    langs: [],
    engine: createJavaScriptRegexEngine({ forgiving: true }),
  });
}

export function loadGrammar(grammar: Grammar): Promise<void> {
  let loading = pending.get(grammar);
  if (!loading) {
    core ??= startCore();
    loading = Promise.all([core, grammars[grammar]()])
      .then(async ([value, { default: rules }]) => {
        await value.loadLanguage(rules);
        highlighter = value;
        ready.add(grammar);
        for (const listener of listeners) listener();
      })
      .catch(() => {});
    pending.set(grammar, loading);
  }
  return loading;
}

function read(source: string, grammar: Grammar, state?: GrammarState) {
  if (!highlighter) throw new Error("highlighter is not ready");
  const lang =
    grammar === "json" ? "jsonc" : grammar === "bash" ? "shellscript" : grammar;
  const rows = highlighter.codeToTokensBase(source, {
    lang,
    theme: "genyxo",
    grammarState: state,
    tokenizeMaxLineLength: 4_000,
  });
  return {
    state: highlighter.getLastGrammarState(rows) ?? undefined,
    lines: rows.map((row): Line => {
      const line: { kind: Kind; text: string }[] = [];
      for (const { content, color } of row) {
        const kind = kinds[Number.parseInt(color?.slice(5, 7) ?? "0", 16)];
        const last = line.at(-1);
        if (last && last.kind === (kind ?? "plain")) last.text += content;
        else line.push({ kind: kind ?? "plain", text: content });
      }
      return line;
    }),
  };
}

function paint(source: string, grammar: Grammar): readonly Line[] {
  const key = `${grammar}\n${source}`;
  const cached = known.get(key);
  if (cached) return cached;
  const cut = source.lastIndexOf("\n") + 1;
  const head = source.slice(0, cut);
  let base =
    running?.grammar === grammar && head.startsWith(running.text)
      ? running
      : { grammar, text: "", lines: [], state: undefined };
  if (head.length > base.text.length) {
    const added = read(head.slice(base.text.length, -1), grammar, base.state);
    base = {
      grammar,
      text: head,
      lines: [...base.lines, ...added.lines],
      state: added.state,
    };
  }
  running = base;
  const lines = [
    ...base.lines,
    ...read(source.slice(cut), grammar, base.state).lines,
  ];
  known.set(key, lines);
  if (known.size > cacheLimit) known.delete([...known.keys()][0]);
  return lines;
}

function sketch(source: string, language: string): readonly Line[] {
  const lines: { kind: Kind; text: string }[][] = [[]];
  for (const token of highlight(source, language))
    for (const [index, text] of token.text.split("\n").entries()) {
      if (index > 0) lines.push([]);
      if (text) lines.at(-1)!.push({ kind: token.kind, text });
    }
  return lines;
}

export function colorLines(
  source: string,
  language: string,
  painted: boolean,
): readonly Line[] {
  const grammar = grammarOf(language);
  if (painted && grammar && source.length <= sizeLimit)
    try {
      return paint(source, grammar);
    } catch {
      return sketch(source, language);
    }
  return sketch(source, language);
}
