import type { Level } from "../routing/difficulty";

export const TOOL_GROUPS = [
  "web",
  "live",
  "media",
  "memory",
  "recall",
  "tasks",
  "code",
  "plugins",
  "skills",
  "documents",
] as const;
export type ToolGroup = (typeof TOOL_GROUPS)[number];

const PURPOSE: Record<ToolGroup, string> = {
  web: "search the web and read pages: news, prices, links, anything recent or uncertain",
  live: "weather, exchange rates, crypto prices, time in a city",
  media: "make images, video, speech or music",
  memory: "remember or forget a fact about the user",
  recall: "look into the user's earlier chats",
  tasks: "do something later or regularly: reminders, scheduled messages",
  code: "run Python: exact calculations, data analysis, charts, spreadsheets",
  plugins: "the user's connected apps",
  skills: "the user's installed skills",
  documents:
    "write a file the user can download: document, slides, spreadsheet, board, design",
};

const INTENT: Record<Exclude<ToolGroup, "skills" | "documents">, RegExp> = {
  web: /https?:\/\/|\bwww\.|\b(latest|news|today|tonight|yesterday|current(ly)?|right now|recent|search|look up|google|find (me|out)|price|cost|release|version|who won|score|schedule of|buy|reviews?|sources?|20(2[5-9]|3\d))\b|новост|новин|сегодня|сьогодні|вчера|вчора|сейчас|зараз|актуальн|последн|останн|найди|знайди|поищи|пошукай|погугли|загугли|сколько стоит|скільки коштує|цен[аыу]|цін[аиу]|источник|джерел|купить|купити|\b(neueste|nachrichten|heute|aktuell|suche|preis|quellen?|últim|noticias|hoy|busca|precio|fuentes?|dernière?s?|actualités|aujourd|cherche|prix)/iu,
  live: /\b(weather|forecast|temperature|rain|snow|exchange rate|currency|convert|bitcoin|btc|eth|crypto|dollar|euro|usd|eur|uah|time in|what time|time is it)\b|погод|температур|дожд|дощ|курс|валют|доллар|долар|євро|евро|гривн|биткоин|біткоїн|крипт|который час|котра година|врем[яе]|\b(wetter|wechselkurs|uhrzeit|clima|tipo de cambio|qué hora|météo|taux de change|quelle heure)/iu,
  media:
    /\b(draw|paint|picture|image|photo|illustration|logo|poster|avatar|video|clip|animat|song|music|melody|voice[- ]?over|read (it )?aloud|speech)\b|нарису|намалю|изобрази|зобрази|картин|зображен|изображен|фото|логотип|постер|аватар|видео|відео|песн|пісн|музык|музик|озвуч|\b(zeichne|bild|musik|dibuja|imagen|música|dessine|musique)/iu,
  memory:
    /\b(remember|forget|don'?t forget|keep in mind|call me|my name is|i am an?|i'm an?|i work|i live|i prefer|i like|i love|i hate|always (answer|reply|write)|from now on)\b|запомни|запам['’]?ятай|забудь|меня зовут|мене звати|я работаю|я працюю|я живу|я люблю|я предпочитаю|я віддаю|мне нравится|мені подоба|всегда (отвечай|пиши)|завжди (відповідай|пиши)|\b(merk dir|vergiss|ich heiße|ich arbeite|recuerda|olvida|me llamo|trabajo|souviens|oublie|je m'appelle|je travaille)/iu,
  recall:
    /\b(earlier|previous(ly)?|last (time|week|month)|other chat|we (discussed|talked|decided|agreed)|you (said|told)|did (we|i) (decide|say|discuss))\b|раньше|раніше|прошл(ый|ом|ой) (чат|раз|недел)|минул(ий|ого|ому) (чат|раз|тижн)|мы (обсуждали|говорили|решили)|ми (обговорювали|говорили|вирішили)|в другом чате|в іншому чаті|\b(letztes mal|früher|besprochen|la última vez|hablamos|la dernière fois|avons (parlé|décidé))/iu,
  tasks:
    /\b(remind|reminder|schedule|every (day|morning|evening|week|month|hour|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|tomorrow|in (a|an|\d+) (minute|hour|day|week)s?|at \d{1,2}(:\d\d)?|daily|weekly|later today)\b|напомни|нагадай|кажд(ый|ое|ую|ые)|щодня|щоранку|щотижня|кожн(ого|ий|у)|завтра|через\s+(\d+|пару|минут|час|хвилин|годин|день|недел|тижд)|по расписанию|за розкладом|\b(erinner|jeden (tag|morgen)|morgen um|recuérda|cada (día|mañana)|mañana a|rappelle|chaque (jour|matin)|demain)/iu,
  code: /\b(calculate|compute|chart|plot|graph|spreadsheet|excel|csv|xlsx|dataset|statistics|average|median|simulate|run (this|the|it)|python)\b|посчитай|порахуй|вычисли|обчисли|график|графік|диаграмм|діаграм|таблиц|статистик|средн(ее|юю)|середн[єю]|запусти|\b(berechne|diagramm|tabelle|calcula|gráfico|tabla|calcule|graphique|tableau)|\d{3,}\s*[-+*/×÷^%]\s*\d|\d+\s*[-+*/×÷^%]\s*\d{3,}/iu,
  plugins:
    /\b(e-?mails?|gmail|inbox|calendar|meeting|event|issues?|pull requests?|PRs?|repos?(itory)?|commits?|slack|notion|linear|jira|drive|docs?|sheets?|trello|figma|discord|telegram|spotify|stripe)\b|почт|пошт|письм|лист(и|ів|а)?\b|календар|встреч|зустріч|репозитор|задач[аиу] в|\b(postfach|kalender|termin|correo|calendario|reunión|courriel|agenda|réunion)/iu,
};

const WORKS: Record<string, ToolGroup> = {
  action: "plugins",
  weather: "live",
  market: "live",
  time: "live",
  sources: "web",
  memory: "memory",
  code: "code",
  task: "tasks",
};

export interface ToolChoiceInput {
  text: string;
  level: Level;
  available: ReadonlySet<ToolGroup>;
  previous?: { question?: string; answer?: string };
  pluginNames?: readonly string[];
  hasData?: boolean;
  codeTurn?: boolean;
  wantsFile?: boolean;
  everything?: boolean;
  insist?: readonly ToolGroup[];
}

export function chooseTools(input: ToolChoiceInput): Set<ToolGroup> {
  const { available } = input;
  if (input.everything) return new Set(available);
  const chosen = new Set<ToolGroup>(input.insist ?? []);
  const short = input.text.trim().split(/\s+/).length <= 8;
  const asked = [input.text, short ? (input.previous?.question ?? "") : ""]
    .join("\n")
    .slice(0, 6_000);
  for (const [group, pattern] of Object.entries(INTENT))
    if (pattern.test(asked)) chosen.add(group as ToolGroup);
  const lower = asked.toLowerCase();
  if (input.pluginNames?.some((name) => lower.includes(name.toLowerCase())))
    chosen.add("plugins");
  for (const [, kind] of (input.previous?.answer ?? "").matchAll(
    /```genyxo-([a-z]+)/g,
  ))
    if (WORKS[kind]) chosen.add(WORKS[kind]);
  if (/\/api\/chat\/media\//.test(input.previous?.answer ?? ""))
    chosen.add("media");
  if (input.hasData) chosen.add("code");
  if (input.wantsFile) chosen.add("documents");
  if (input.codeTurn)
    for (const group of ["media", "live", "recall", "tasks", "code"] as const)
      chosen.delete(group);
  else if (input.level !== "easy") {
    chosen.add("web");
    chosen.add("skills");
  }
  return new Set([...chosen].filter((group) => available.has(group)));
}

const NAME = "genyxo_more_tools";
export const isMoreTools = (name: string) => name === NAME;
export const MORE_TOOLS_PROMPT = `You have more abilities than the tools listed here. When the request needs one, call ${NAME} first instead of saying you cannot, and never mention it. Answer directly when you can.`;

export function moreToolsDeclaration(
  left: readonly ToolGroup[],
  pluginNames: readonly string[] = [],
) {
  const about = left.map((group) =>
    group === "plugins" && pluginNames.length
      ? `plugins: the user's connected apps (${pluginNames.slice(0, 12).join(", ")})`
      : `${group}: ${PURPOSE[group]}`,
  );
  return {
    name: NAME,
    description: `Connects more tools for this answer. ${about.join("; ")}.`,
    parameters: {
      type: "object",
      properties: {
        groups: {
          type: "array",
          items: { type: "string", enum: [...left] },
          description: "The groups to connect",
        },
      },
      required: ["groups"],
    },
  };
}

export function readGroups(
  input: unknown,
  left: readonly ToolGroup[],
): ToolGroup[] {
  const asked = (input as { groups?: unknown } | null)?.groups;
  const names = (Array.isArray(asked) ? asked : [asked]).map(String);
  return left.filter((group) => names.includes(group));
}
