const names: Readonly<Record<string, string>> = {
  bash: "Bash",
  bat: "Batch",
  c: "C",
  cpp: "C++",
  csharp: "C#",
  css: "CSS",
  csv: "CSV",
  dart: "Dart",
  diff: "Diff",
  docker: "Dockerfile",
  elixir: "Elixir",
  go: "Go",
  graphql: "GraphQL",
  haskell: "Haskell",
  html: "HTML",
  http: "HTTP",
  ini: "INI",
  java: "Java",
  javascript: "JavaScript",
  json: "JSON",
  jsx: "JSX",
  julia: "Julia",
  kotlin: "Kotlin",
  latex: "LaTeX",
  less: "Less",
  lua: "Lua",
  make: "Makefile",
  markdown: "Markdown",
  matlab: "MATLAB",
  mermaid: "Mermaid",
  nginx: "Nginx",
  "objective-c": "Objective-C",
  perl: "Perl",
  php: "PHP",
  powershell: "PowerShell",
  prisma: "Prisma",
  proto: "Protocol Buffers",
  python: "Python",
  r: "R",
  regex: "RegExp",
  ruby: "Ruby",
  rust: "Rust",
  scala: "Scala",
  scss: "SCSS",
  solidity: "Solidity",
  sql: "SQL",
  svelte: "Svelte",
  swift: "Swift",
  terraform: "Terraform",
  toml: "TOML",
  tsx: "TSX",
  typescript: "TypeScript",
  vue: "Vue",
  xml: "XML",
  yaml: "YAML",
  zig: "Zig",
};
const aliases: Readonly<Record<string, string>> = {
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  console: "bash",
  shellsession: "bash",
  shellscript: "bash",
  cmd: "bat",
  batch: "bat",
  h: "c",
  "c++": "cpp",
  cc: "cpp",
  hpp: "cpp",
  cxx: "cpp",
  "c#": "csharp",
  cs: "csharp",
  dockerfile: "docker",
  patch: "diff",
  ex: "elixir",
  exs: "elixir",
  golang: "go",
  gql: "graphql",
  hs: "haskell",
  htm: "html",
  svg: "xml",
  conf: "ini",
  env: "ini",
  properties: "ini",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  json5: "json",
  jsonc: "json",
  jsonl: "json",
  webmanifest: "json",
  jl: "julia",
  kt: "kotlin",
  kts: "kotlin",
  tex: "latex",
  makefile: "make",
  md: "markdown",
  mdx: "markdown",
  m: "matlab",
  objc: "objective-c",
  pl: "perl",
  ps1: "powershell",
  pwsh: "powershell",
  ps: "powershell",
  protobuf: "proto",
  py: "python",
  python3: "python",
  regexp: "regex",
  rb: "ruby",
  rs: "rust",
  sass: "scss",
  sol: "solidity",
  postgres: "sql",
  postgresql: "sql",
  mysql: "sql",
  sqlite: "sql",
  tf: "terraform",
  hcl: "terraform",
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  xsl: "xml",
  plist: "xml",
  yml: "yaml",
};
const extensions: Readonly<Record<string, string>> = {
  bash: "sh",
  csharp: "cs",
  docker: "Dockerfile",
  elixir: "ex",
  graphql: "graphql",
  haskell: "hs",
  javascript: "js",
  julia: "jl",
  kotlin: "kt",
  latex: "tex",
  make: "mk",
  markdown: "md",
  matlab: "m",
  mermaid: "mmd",
  nginx: "conf",
  "objective-c": "m",
  perl: "pl",
  powershell: "ps1",
  python: "py",
  regex: "txt",
  ruby: "rb",
  rust: "rs",
  solidity: "sol",
  terraform: "tf",
  typescript: "ts",
  yaml: "yml",
};
const plain = new Set([
  "",
  "text",
  "txt",
  "plain",
  "plaintext",
  "output",
  "log",
  "logs",
  "none",
  "ascii",
]);

export const languageId = (language: string) => {
  const name = language.toLowerCase();
  return aliases[name] ?? name;
};
export const isPlain = (language: string) => plain.has(language.toLowerCase());
export const isTerminal = (language: string) =>
  ["bash", "powershell", "bat"].includes(languageId(language));
export const languageName = (language: string) =>
  names[languageId(language)] ?? language;

export function fileName(language: string, name: string) {
  if (name) return name.split(/[\\/]/).at(-1) ?? name;
  const id = languageId(language);
  const end = isPlain(id) || !(id in names) ? "txt" : (extensions[id] ?? id);
  return end === "Dockerfile" ? end : `genyxo.${end}`;
}

const prompt = /^\s*(?:\$|PS(?: [^>\n]*)?>|[A-Z]:\\[^>\n]*>|❯)\s+/;

export function copyable(source: string, language: string) {
  if (!isTerminal(language)) return source;
  const lines = source.split("\n");
  if (!lines.some((line) => prompt.test(line))) return source;
  const kept: string[] = [];
  let going = false;
  for (const line of lines) {
    if (prompt.test(line)) kept.push(line.replace(prompt, ""));
    else if (going) kept.push(line);
    else continue;
    going = /[\\`]$/.test(line);
  }
  return kept.join("\n");
}

export function tidyJson(source: string, language: string) {
  if (languageId(language) !== "json" || source.trim().includes("\n"))
    return source;
  try {
    const value: unknown = JSON.parse(source);
    return source.length > 60 ? JSON.stringify(value, null, 2) : source;
  } catch {
    return source;
  }
}

export type DiffKind = "add" | "remove" | "hunk" | "meta" | "same";
export const diffKind = (line: string): DiffKind =>
  /^(?:\+\+\+|---|diff |index |new file|deleted file|similarity|rename )/.test(
    line,
  )
    ? "meta"
    : line.startsWith("@@")
      ? "hunk"
      : line.startsWith("+")
        ? "add"
        : line.startsWith("-")
          ? "remove"
          : "same";
