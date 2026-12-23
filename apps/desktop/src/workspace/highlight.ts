export type Token = Readonly<{
  kind: "plain" | "comment" | "string" | "number" | "keyword";
  text: string;
}>;

const words = new Set(
  "abstract and as async await bool boolean break case catch char class const constexpr continue crate def default defer del delete do double elif else enum except export extends extern false False final finally float fn for foreach from func function global go goto if impl implements import in instanceof int interface is lambda let long loop match mod mut namespace new nil None not null nullptr number object of operator or override package pass private protected pub public raise readonly ref return self Self short static string struct super switch template this throw throws trait true True try type typedef typeof undefined union unsafe unsigned use using var virtual void where while with yield select insert update from where join create table".split(
    " ",
  ),
);
const hashed = new Set(
  "py python rb ruby sh bash zsh shell powershell ps1 yaml yml toml dockerfile make ini conf env r perl".split(
    " ",
  ),
);
const dashed = new Set("sql lua hs haskell".split(" "));
const plain = new Set(["", "text", "txt", "plain", "md", "markdown", "diff"]);
const limit = 60_000;

const shared =
  /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\b(\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?|0x[\da-f]+)\b|([\p{L}_$][\p{L}\p{N}_$]*)/giu;
const patterns = {
  slash: new RegExp(`(\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/)|${shared.source}`, "giu"),
  hash: new RegExp(`(#[^\\n]*)|${shared.source}`, "giu"),
  dash: new RegExp(`(--[^\\n]*)|${shared.source}`, "giu"),
  markup: /(<!--[\s\S]*?-->)|("[^"\n]*"|'[^'\n]*')|\b(\d+)\b|((?<=<\/?)[\w:-]+)/giu,
} as const;

export function highlight(source: string, language: string): readonly Token[] {
  const name = language.toLowerCase();
  if (plain.has(name) || source.length > limit)
    return [{ kind: "plain", text: source }];
  const markup = ["html", "xml", "svg", "vue"].includes(name);
  const pattern = markup
    ? patterns.markup
    : hashed.has(name)
      ? patterns.hash
      : dashed.has(name)
        ? patterns.dash
        : patterns.slash;
  const tokens: Token[] = [];
  let end = 0;
  const push = (kind: Token["kind"], text: string) => {
    if (!text) return;
    const last = tokens.at(-1);
    if (last?.kind === kind)
      tokens[tokens.length - 1] = { kind, text: last.text + text };
    else tokens.push({ kind, text });
  };
  for (const match of source.matchAll(pattern)) {
    push("plain", source.slice(end, match.index));
    end = match.index + match[0].length;
    push(
      match[1]
        ? "comment"
        : match[2]
          ? "string"
          : match[3]
            ? "number"
            : markup || words.has(match[4])
              ? "keyword"
              : "plain",
      match[0],
    );
  }
  push("plain", source.slice(end));
  return tokens;
}

export const languageOf = (path: string) => {
  const name = path.split("/").at(-1) ?? "";
  return name.includes(".") ? (name.split(".").at(-1) ?? "") : name;
};
