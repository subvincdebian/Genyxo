import { replaceCards } from "../../common/plain-text";

const MAKE =
  "(?:make|build|create|write|develop|design|implement|prepare|generate|code|сдела\\p{L}*|зроб\\p{L}*|созда\\p{L}*|створ\\p{L}*|напиш\\p{L}*|разработ\\p{L}*|розроб\\p{L}*|спроект\\p{L}*|спроєкт\\p{L}*|подготов\\p{L}*|підготу\\p{L}*|постро\\p{L}*|побуду\\p{L}*|реализ\\p{L}*|реаліз\\p{L}*|erstell\\p{L}*|schreib\\p{L}*|entwick\\p{L}*|entwirf|baue?|crea|escrib\\p{L}*|desarroll\\p{L}*|haz|prepara|crée\\p{L}*|écris|développe\\p{L}*|prépare\\p{L}*|fais)";
const BIG =
  "(?:web ?sites?|web ?apps?|apps?|applications?|landing(?: page)?s?|games?|dashboards?|crm|platforms?|systems?(?! (?:prompt|message))|backends?|bots?|online stores?|web ?shops?|presentations?|slide decks?|pitch decks?|slides|business plans?|reports?|thesis|coursework|term papers?|research papers?|books?|courses?|curriculum|strateg(?:y|ies)|сайт\\p{L}*|приложени\\p{L}*|застосун\\p{L}*|додат(?:ок|ку)|лендинг\\p{L}*|лендінг\\p{L}*|игр[уы]|гр[уи]|дашборд\\p{L}*|платформ\\p{L}*|систем[уы](?! (?:уравн|рівн))|бот\\p{L}?|(?:интернет|інтернет)-магазин\\p{L}*|презентаци\\p{L}*|презентаці\\p{L}*|бизнес-план\\p{L}*|бізнес-план\\p{L}*|отч[её]т\\p{L}*|звіт\\p{L}*|реферат\\p{L}*|диплом\\p{L}*|курсов\\p{L}*|книг\\p{L}*|курс|стратеги\\p{L}*|стратегі\\p{L}*|webseite\\p{L}*|anwendung\\p{L}*|spiel|präsentation\\p{L}*|bericht\\p{L}*|geschäftsplan|hausarbeit|sitio web|página web|aplicación|juego|presentación|informe|plan de negocio|site web|application|jeu|présentation|rapport|mémoire)";
const LINKS =
  "(?:for|about|on|of|to|from|with|in|для|про|о|об|обо|к|до|на|в|у|из|з|із|по|від|от|für|über|zu|von|para|sobre|de|del|pour|sur|du)";
const edge = (source: string) => `(?<!\\p{L})${source}(?!\\p{L})`;

const TASK = new RegExp(
  `${edge(MAKE)}(?:\\s+(?!${LINKS}(?!\\p{L}))[^\\s.!?:;,]+,?){0,5}?\\s+["«“]?${edge(BIG)}`,
  "iu",
);
const ACTION = new RegExp(edge(MAKE), "iu");
const ASKS = new RegExp(
  `^\\s*${edge("(?:how|what|why|which|who|when|как|что|почему|зачем|какой|какие|сколько|як|що|чому|який|які|скільки|wie|was|warum|cómo|qué|por qué|comment|pourquoi|quel\\p{L}*)")}`,
  "iu",
);
const SMALL = new RegExp(
  edge(
    "(?:short|brief|small|tiny|simple|quick|mini|one[- ]page|коротк\\p{L}*|кратк\\p{L}*|небольш\\p{L}*|невелик\\p{L}*|маленьк\\p{L}*|прост(?:ой|ую|ое|ий|у|е|еньк\\p{L}*)|kurz\\p{L}*|klein\\p{L}*|einfach\\p{L}*|cort[ao]|breve|sencill[ao]|simples?|court\\p{L}*|petit\\p{L}*)",
  ),
  "iu",
);
const AT_ONCE =
  /\b(without (a )?plan|no plan|right away|ohne plan|sin plan|sans plan)\b|без план|сразу|одразу/iu;

export function needsPlan(text: string): boolean {
  const start = text.trim().slice(0, 1_500);
  if (!start || ASKS.test(start) || AT_ONCE.test(start)) return false;
  const parts = start
    .split("\n")
    .filter((line) => /^\s*(?:[-*•]|\d+[.)])\s+/.test(line));
  if (parts.filter((line) => ACTION.test(line)).length >= 3) return true;
  return TASK.test(start) && !SMALL.test(start.slice(0, 300));
}

export function readSteps(text: string): string[] {
  let steps: string[] = [];
  replaceCards(text, (card, kind, json) => {
    if (kind !== "plan") return card;
    try {
      const value = JSON.parse(json) as { steps?: unknown } | null;
      if (Array.isArray(value?.steps))
        steps = value.steps
          .filter((step): step is string => typeof step === "string")
          .map((step) => step.replace(/\s+/g, " ").trim().slice(0, 200))
          .filter(Boolean)
          .slice(0, 12);
    } catch {
      return card;
    }
    return card;
  });
  return steps;
}

export interface OfferedPlan {
  steps: string[];
  task: string;
}

export function offeredPlan(
  history: readonly { sender: string; content?: string | null }[],
): OfferedPlan | null {
  const last = history.at(-1);
  if (last?.sender !== "bot") return null;
  const steps = readSteps(last.content ?? "");
  if (!steps.length) return null;
  const asked: string[] = [];
  for (let index = history.length - 1; index >= 0; index--) {
    const { sender, content } = history[index];
    if (sender === "bot") {
      if (!readSteps(content ?? "").length) break;
    } else asked.unshift(content ?? "");
  }
  return { steps, task: asked.join("\n") };
}

export const PLAN_FIRST_PROMPT = [
  "This is a big task, so agree on the plan before doing any of it.",
  "Reply with one short sentence that says what the user will get, then one ```genyxo-plan block holding JSON, and nothing after it:",
  '```genyxo-plan\n{"steps": ["First step", "Second step"]}\n```',
  "Give 3 to 8 steps in the order you will do them, in the user's language. Each step names a concrete result in under 100 characters, including the choices that would be costly to change later (structure, content, style, technology). The last step checks the result against the request.",
  "Do not start the work, do not ask questions and do not mention the block: the user sees the steps with buttons to start or to change the plan.",
].join("\n");

const PROGRESS = /\n*```genyxo-plan[^\n]*\n\s*\{\s*"done"[^}\n]*\}\s*```\n*/g;
export const withoutProgress = (text: string) =>
  text.replace(PROGRESS, "\n\n").trim();

export function closePlan(text: string, steps: number): string {
  const marks = [...text.matchAll(/^\s*\{\s*"done"\s*:\s*(\d+)\s*\}/gm)];
  const done = Math.max(0, ...marks.map(([, count]) => Number(count)));
  return done < steps
    ? `\n\n\`\`\`genyxo-plan\n{"done": ${steps}}\n\`\`\`\n`
    : "";
}

export const followPrompt = (steps: readonly string[]) =>
  [
    "Your last answer offered this plan:",
    ...steps.map((step, index) => `${index + 1}. ${step}`),
    'If the user agrees, do the whole task now, in this answer: go through the steps in order, do each one in full depth, skip none, do not plan again or repeat the plan. Show progress with small blocks: begin with ```genyxo-plan holding {"done": 0}, then add one with the new number of finished steps right after the text of a finished step, never several in a row. When the whole result is one file, add only one after the file, with all steps. Never put such a block inside a file or a code block, and never mention it. Before you finish, check the result against every step and fix what is missing.',
    'If the user asks to change the plan, do not start. Reply with one short sentence and the whole updated plan as one ```genyxo-plan block holding JSON {"steps": ["..."]}, and nothing after it.',
    "If the message is about something else, just answer it.",
  ].join("\n");
