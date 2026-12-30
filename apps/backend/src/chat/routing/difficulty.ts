import { needsPlan } from "../turn/plan-first";

export type Level = "easy" | "medium" | "hard";

const HARD =
  /\b(prove|proof|theorem|derive|integral|differential|optimi[sz]e|architect(?:ure)?|refactor|debug|trade-?offs?|step[- ]by[- ]step|in depth|detailed|comprehensive|algorithm|research)\b|(докаж|доведи|інтеграл|интеграл|оптимиз|оптиміз|архитектур|архітектур|рефактор|отлад|алгоритм|подробн|детальн|пошагов|покроков|проанализируй|проаналізуй|исследуй|досліди)|\b(beweise|herleiten|ausführlich|architektur|démontre|détaillé|approfondi|demuestra|detallad|exhaustiv)/iu;
const CODE = /```|=>|\b(function|class|const|def|import|SELECT)\b.*[({;]/;
const FOLLOW_UP =
  /^(yes|no|ok|okay|thanks|thank you|hi|hello|hey|да|нет|ок|окей|спасибо|привет|так|ні|дякую|привіт|ja|nein|danke|hallo|oui|non|merci|salut|bonjour|sí|si|gracias|hola)[\s.!?]*$/iu;

export function levelOf(input: {
  text: string;
  files?: number;
  mode?: string;
  category?: string;
}): Level {
  const text = input.text.trim();
  const words = text.split(/\s+/).filter(Boolean).length;
  if (input.mode === "research" || input.mode === "agent") return "hard";
  if (FOLLOW_UP.test(text) && !input.files) return "easy";
  if (needsPlan(text)) return "hard";
  const heavy = Number(HARD.test(text)) + Number(CODE.test(text));
  if (heavy === 2 || text.length > 2_500 || (heavy === 1 && words > 25))
    return "hard";
  if (
    heavy ||
    input.files ||
    input.mode ||
    words > 14 ||
    text.length > 110 ||
    ["code", "reasoning", "writing", "search", "files"].includes(
      input.category ?? "",
    )
  )
    return "medium";
  return "easy";
}
