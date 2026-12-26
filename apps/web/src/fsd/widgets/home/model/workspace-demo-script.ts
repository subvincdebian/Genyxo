// Scripted content for the interactive workspace preview on the landing page.
// Nothing here is sent to a model: the preview replays these turns and answers
// any typed prompt with an invitation to open the real chat.

export type DemoModelTab = "chat" | "image" | "video";
export interface DemoModel { id: string; name: string; provider: string; logo: string; tab: DemoModelTab; mono?: boolean }

export const demoModels: DemoModel[] = [
  { id: "gemini-3.5-flash", name: "Gemini 3.5 Flash", provider: "Gemini", logo: "/images/models/gemini.svg", tab: "chat" },
  { id: "gemini-3.5-flash-lite", name: "Gemini 3.5 Flash-Lite", provider: "Gemini", logo: "/images/models/gemini.svg", tab: "chat" },
  { id: "claude-opus-5.5", name: "Claude Opus 5.5", provider: "Claude", logo: "/images/models/claude-ai.svg", tab: "chat" },
  { id: "gpt-6.1-sol", name: "GPT-6.1 Sol", provider: "OpenAI", logo: "/images/models/openai.svg", tab: "chat", mono: true },
  { id: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen", provider: "Gemini", logo: "/images/models/gemini.svg", tab: "chat" },
  { id: "gpt-oss-120b", name: "GPT-OSS 120B", provider: "OpenAI", logo: "/images/models/openai.svg", tab: "chat", mono: true },
  { id: "qwen-3.8", name: "Qwen 3.8", provider: "Qwen", logo: "/images/models/qwen.svg", tab: "chat", mono: true },
  { id: "nemotron-3-ultra", name: "Nemotron 3 Ultra", provider: "NVIDIA", logo: "/images/models/nvidia-nemotron.svg", tab: "chat" },
  { id: "flux-2-dev", name: "FLUX.2 Dev", provider: "FLUX", logo: "/images/flux-mark.svg", tab: "image", mono: true },
  { id: "flux-1-schnell", name: "FLUX.1 Schnell", provider: "FLUX", logo: "/images/flux-mark.svg", tab: "image", mono: true },
];

type DemoStep = { icon: "file" | "globe" | "code" | "image" | "mail" | "plugins"; verb: string; target: string };
export type DemoBlock =
  | { type: "text"; text: string }
  | { type: "list"; items: string[] }
  | { type: "code"; file: string; added: number; removed: number; lines: { text: string; kind?: "add" | "del" }[] }
  | { type: "image"; caption: string }
  | { type: "sources"; items: string[] }
  | { type: "cta"; text: string; label: string }
  | { type: "action"; to: string[]; subject: string; body: string };
export interface DemoTurn { prompt: string; model: string; thought: number; steps: DemoStep[]; blocks: DemoBlock[] }
interface DemoChat { id: string; title: string; turn: DemoTurn }

export interface DemoCopy {
  brand: string; new_chat: string; scheduled: string; library: string; plugins: string; overview: string; recent: string; menu: string;
  search: string; collapse: string; welcome: string; welcome_sub: string; placeholder: string; credits: string; add_credits: string;
  tab_chat: string; tab_image: string; tab_video: string; search_models: string; auto: string; auto_note: string; video_empty: string;
  thinking: string; thought: string; generating: string; stop: string; send: string; add_files: string; voice: string;
  chips: { label: string; prompt: string; icon: "image" | "code" | "globe" | "sparkles" }[];
  full_only: string; open_chat: string; preview_badge: string; reply: string; reply_cta: string; copy: string; copied: string; retry: string;
  just_now: string; followup: string; chats: DemoChat[];
  live: { title: string; listening: string; thinking: string; speaking: string; user: string; reply: string; end: string; mute: string; muted: string; camera: string; screen: string };
  action: { title: string; via: string; pending: string; running: string; done: string; cancelled: string; to: string; subject: string; confirm: string; cancel: string; sent: string; after: string; cancelled_after: string };
}

const en: DemoCopy = {
  brand: "Genyxo", new_chat: "New chat", scheduled: "Scheduled", library: "Library", plugins: "Plugins", overview: "Overview",
  recent: "Recent", menu: "Menu", search: "Search chats", collapse: "Toggle sidebar",
  welcome: "What can we create together?", welcome_sub: "Every leading model, one credit balance. Ask anything or pick a starting point.",
  placeholder: "Message Genyxo…", credits: "credits", add_credits: "Add credits",
  tab_chat: "Chat", tab_image: "Image", tab_video: "Video", search_models: "Search models", auto: "Auto", auto_note: "Best model for each message",
  video_empty: "Video models are listed in the full workspace.",
  thinking: "Thinking", thought: "Thought for {s}s", generating: "Generating image", stop: "Stop", send: "Send", add_files: "Add files", voice: "Voice",
  chips: [
    { label: "Create an image", prompt: "Create a cinematic poster of a glass city under the aurora", icon: "image" },
    { label: "Write code", prompt: "Write a debounce hook in TypeScript", icon: "code" },
    { label: "Research", prompt: "Summarise this week's news about open models", icon: "globe" },
    { label: "Make a plan", prompt: "Plan a product launch in four weeks", icon: "sparkles" },
  ],
  full_only: "{name} opens in the full workspace.", open_chat: "Open chat", preview_badge: "Interactive preview",
  reply: "This is a preview of the Genyxo workspace, so {model} hasn't read your message yet. Open the chat to send it for real - your conversation, model and credits stay in one place.",
  reply_cta: "Try it in Genyxo Chat", copy: "Copy", copied: "Copied", retry: "Regenerate", just_now: "now", followup: "Now turn it into a short Instagram caption",
  live: {
    title: "Gemini Live", listening: "Listening", thinking: "Thinking", speaking: "Speaking",
    user: "Help me name our new cold brew line.",
    reply: "How about “Slow Tide”? It sounds calm and crafted - and it hints at the long, cold steep behind every bottle.",
    end: "End", mute: "Mute", muted: "Microphone muted", camera: "Camera", screen: "Share screen",
  },
  action: {
    title: "Send email", via: "Gmail · plugin action", pending: "Needs your confirmation", running: "Sending", done: "Sent", cancelled: "Cancelled",
    to: "To", subject: "Subject", confirm: "Confirm and send", cancel: "Cancel", sent: "Delivered just now",
    after: "Sent to 3 people from your Gmail. I'll flag any replies in this chat.", cancelled_after: "Okay, nothing was sent. The draft stays here if you change your mind.",
  },
  chats: [
    { id: "launch", title: "Launch plan for a coffee brand", turn: {
      prompt: "Plan the launch of our new cold-brew line. Use the brief I attached.", model: "claude-opus-5.5", thought: 4,
      steps: [{ icon: "file", verb: "Read", target: "brand-brief.pdf" }, { icon: "globe", verb: "Searched", target: "cold brew launch benchmarks" }],
      blocks: [
        { type: "text", text: "Here's a four-week plan built around the tone in your brief - calm, crafted and a little playful." },
        { type: "list", items: ["Week 1 - Tease: macro shots of the brew, no product name yet.", "Week 2 - Reveal: launch film and a limited first batch.", "Week 3 - Taste: pop-up tastings in three partner cafés.", "Week 4 - Stay: subscription offer for first-batch buyers."] },
        { type: "text", text: "Want me to draft the launch film script next?" },
      ] } },
    { id: "recap", title: "Email the launch recap", turn: {
      prompt: "Email the launch recap to the team from my Gmail", model: "gemini-3.5-flash", thought: 3,
      steps: [{ icon: "plugins", verb: "Connected", target: "Gmail" }, { icon: "file", verb: "Read", target: "Launch plan for a coffee brand" }],
      blocks: [
        { type: "text", text: "Here's the draft. Nothing leaves your inbox until you confirm." },
        { type: "action", to: ["maya@example.com", "leo@example.com", "team@example.com"], subject: "Slow Tide - launch plan for the next four weeks", body: "Hi team,\n\nThe cold brew launch runs in four beats: tease, reveal, taste and stay. Pop-ups go live in week three - tasting slots are in the shared calendar.\n\nThanks,\nGenyxo for Alex" },
      ] } },
    { id: "poster", title: "Aurora glass city poster", turn: {
      prompt: "Create a cinematic poster of a glass city under the aurora", model: "flux-2-dev", thought: 2,
      steps: [{ icon: "image", verb: "Composed", target: "16:9 · cinematic light" }],
      blocks: [{ type: "image", caption: "Glass city under the aurora · FLUX.2 Dev" }, { type: "text", text: "I kept the skyline low so the aurora carries the frame. Want a vertical version for stories?" }] } },
    { id: "hook", title: "Debounce hook in TypeScript", turn: {
      prompt: "Write a debounce hook in TypeScript", model: "gpt-oss-120b", thought: 3,
      steps: [{ icon: "code", verb: "Edited", target: "use-debounce.ts" }],
      blocks: [
        { type: "code", file: "use-debounce.ts", added: 9, removed: 1, lines: [
          { text: "import { useEffect, useState } from \"react\";" }, { text: "" },
          { text: "export function useDebounce<T>(value: T, delay = 300) {", kind: "add" },
          { text: "  const [debounced, setDebounced] = useState(value);", kind: "add" },
          { text: "  useEffect(() => {", kind: "add" },
          { text: "    const id = setTimeout(() => setDebounced(value), delay);", kind: "add" },
          { text: "    return () => clearTimeout(id);", kind: "add" },
          { text: "  }, [value, delay]);", kind: "add" },
          { text: "  return debounced;", kind: "add" }, { text: "}", kind: "add" },
        ] },
        { text: "The timer resets on every change, so the value settles only after the user stops typing.", type: "text" },
      ] } },
    { id: "research", title: "Open models - weekly digest", turn: {
      prompt: "Summarise this week's news about open models", model: "gemini-3.5-flash", thought: 5,
      steps: [{ icon: "globe", verb: "Searched", target: "open model releases this week" }, { icon: "globe", verb: "Read", target: "4 sources" }],
      blocks: [
        { type: "text", text: "Three things stood out this week:" },
        { type: "list", items: ["Smaller models keep closing the gap on reasoning benchmarks.", "More releases ship with permissive licences for commercial use.", "Tool use and long context are becoming default features."] },
        { type: "sources", items: ["Model cards", "Release notes", "Benchmarks", "Community forums"] },
      ] } },
  ],
};

const uk: DemoCopy = {
  ...en,
  new_chat: "Новий чат", scheduled: "Заплановані", library: "Бібліотека", plugins: "Плагіни", overview: "Огляд",
  recent: "Нещодавні", menu: "Меню", search: "Пошук чатів", collapse: "Згорнути бічну панель",
  welcome: "Що створимо разом?", welcome_sub: "Провідні моделі, один баланс кредитів. Запитайте будь-що або оберіть початок.",
  placeholder: "Напишіть Genyxo…", credits: "кредитів", add_credits: "Поповнити",
  tab_chat: "Чат", tab_image: "Зображення", tab_video: "Відео", search_models: "Пошук моделей", auto: "Авто", auto_note: "Найкраща модель для кожного повідомлення",
  video_empty: "Відеомоделі доступні в повному робочому просторі.",
  thinking: "Думає", thought: "Думав {s} с", generating: "Створює зображення", stop: "Зупинити", send: "Надіслати", add_files: "Додати файли", voice: "Голос",
  chips: [
    { label: "Створити зображення", prompt: "Створи кінематографічний постер скляного міста під полярним сяйвом", icon: "image" },
    { label: "Написати код", prompt: "Напиши debounce-хук на TypeScript", icon: "code" },
    { label: "Дослідити", prompt: "Підсумуй новини тижня про відкриті моделі", icon: "globe" },
    { label: "Скласти план", prompt: "Сплануй запуск продукту за чотири тижні", icon: "sparkles" },
  ],
  full_only: "{name} відкривається в повному робочому просторі.", open_chat: "Відкрити чат", preview_badge: "Інтерактивний перегляд",
  reply: "Це попередній перегляд робочого простору Genyxo, тож {model} ще не прочитала ваше повідомлення. Відкрийте чат, щоб надіслати його по-справжньому - розмова, модель і кредити залишаться в одному місці.",
  reply_cta: "Спробувати в Genyxo Chat", copy: "Копіювати", copied: "Скопійовано", retry: "Згенерувати ще", just_now: "щойно", followup: "Тепер зроби з цього короткий підпис для Instagram",
  live: {
    title: "Gemini Live", listening: "Слухає", thinking: "Думає", speaking: "Говорить",
    user: "Допоможи назвати нашу нову лінійку колд-брю.",
    reply: "Як щодо «Slow Tide»? Звучить спокійно й майстерно - і натякає на довге холодне настоювання в кожній пляшці.",
    end: "Завершити", mute: "Вимкнути мікрофон", muted: "Мікрофон вимкнено", camera: "Камера", screen: "Показати екран",
  },
  action: {
    title: "Надіслати лист", via: "Gmail · дія плагіна", pending: "Потрібне ваше підтвердження", running: "Надсилання", done: "Надіслано", cancelled: "Скасовано",
    to: "Кому", subject: "Тема", confirm: "Підтвердити й надіслати", cancel: "Скасувати", sent: "Доставлено щойно",
    after: "Надіслано 3 людям з вашого Gmail. Я позначу відповіді в цьому чаті.", cancelled_after: "Гаразд, нічого не надіслано. Чернетка лишається тут.",
  },
  chats: [
    { id: "launch", title: "План запуску кавового бренду", turn: {
      prompt: "Сплануй запуск нашої нової лінійки колд-брю. Використай бриф, який я додав.", model: "claude-opus-5.5", thought: 4,
      steps: [{ icon: "file", verb: "Прочитав", target: "brand-brief.pdf" }, { icon: "globe", verb: "Знайшов", target: "бенчмарки запусків колд-брю" }],
      blocks: [
        { type: "text", text: "Ось чотиритижневий план у тоні вашого брифу - спокійно, майстерно й трохи грайливо." },
        { type: "list", items: ["Тиждень 1 - Інтрига: макрозйомка напою, без назви продукту.", "Тиждень 2 - Розкриття: запусковий ролик і лімітована перша партія.", "Тиждень 3 - Дегустація: поп-ап у трьох кав'ярнях-партнерах.", "Тиждень 4 - Утримання: підписка для покупців першої партії."] },
        { type: "text", text: "Підготувати сценарій запускового ролика?" },
      ] } },
    { id: "recap", title: "Лист із підсумком запуску", turn: {
      prompt: "Надішли команді підсумок запуску з мого Gmail", model: "gemini-3.5-flash", thought: 3,
      steps: [{ icon: "plugins", verb: "Підключив", target: "Gmail" }, { icon: "file", verb: "Прочитав", target: "План запуску кавового бренду" }],
      blocks: [
        { type: "text", text: "Ось чернетка. Нічого не буде надіслано, доки ви не підтвердите." },
        { type: "action", to: ["maya@example.com", "leo@example.com", "team@example.com"], subject: "Slow Tide - план запуску на чотири тижні", body: "Привіт, команда!\n\nЗапуск колд-брю має чотири етапи: інтрига, розкриття, дегустація й утримання. Поп-апи стартують на третьому тижні - слоти дегустацій у спільному календарі.\n\nДякую,\nGenyxo для Олекса" },
      ] } },
    { id: "poster", title: "Постер скляного міста", turn: {
      prompt: "Створи кінематографічний постер скляного міста під полярним сяйвом", model: "flux-2-dev", thought: 2,
      steps: [{ icon: "image", verb: "Скомпонував", target: "16:9 · кінематографічне світло" }],
      blocks: [{ type: "image", caption: "Скляне місто під полярним сяйвом · FLUX.2 Dev" }, { type: "text", text: "Я тримав лінію міста низько, щоб сяйво вело кадр. Зробити вертикальну версію для сторіс?" }] } },
    { id: "hook", title: "Debounce-хук на TypeScript", turn: {
      prompt: "Напиши debounce-хук на TypeScript", model: "gpt-oss-120b", thought: 3,
      steps: [{ icon: "code", verb: "Змінив", target: "use-debounce.ts" }],
      blocks: [
        { ...(en.chats.find(chat => chat.id === "hook")!.turn.blocks[0]) },
        { type: "text", text: "Таймер скидається при кожній зміні, тож значення встановлюється лише після того, як користувач перестане друкувати." },
      ] } },
    { id: "research", title: "Відкриті моделі - дайджест тижня", turn: {
      prompt: "Підсумуй новини тижня про відкриті моделі", model: "gemini-3.5-flash", thought: 5,
      steps: [{ icon: "globe", verb: "Знайшов", target: "релізи відкритих моделей цього тижня" }, { icon: "globe", verb: "Прочитав", target: "4 джерела" }],
      blocks: [
        { type: "text", text: "Цього тижня вирізнилися три речі:" },
        { type: "list", items: ["Менші моделі й далі наздоганяють великі в тестах на міркування.", "Більше релізів виходить із дозвільними ліцензіями для комерції.", "Інструменти й довгий контекст стають стандартом."] },
        { type: "sources", items: ["Картки моделей", "Нотатки релізів", "Бенчмарки", "Форуми спільноти"] },
      ] } },
  ],
};

const hookCode = en.chats.find(chat => chat.id === "hook")!.turn.blocks[0];
const recipients = ["maya@example.com", "leo@example.com", "team@example.com"];

const de: DemoCopy = {
  ...en,
  new_chat: "Neuer Chat", scheduled: "Geplant", library: "Bibliothek", plugins: "Plugins", overview: "Übersicht",
  recent: "Zuletzt", menu: "Menü", search: "Chats durchsuchen", collapse: "Seitenleiste umschalten",
  welcome: "Was erschaffen wir heute gemeinsam?", welcome_sub: "Alle führenden Modelle, ein Guthaben. Frag einfach oder wähle einen Einstieg.",
  placeholder: "Nachricht an Genyxo…", credits: "Credits", add_credits: "Aufladen",
  tab_chat: "Chat", tab_image: "Bild", tab_video: "Video", search_models: "Modelle suchen", auto: "Auto", auto_note: "Das beste Modell für jede Nachricht",
  video_empty: "Videomodelle findest du im vollständigen Workspace.",
  thinking: "Denkt nach", thought: "{s} s nachgedacht", generating: "Bild wird erstellt", stop: "Stopp", send: "Senden", add_files: "Dateien hinzufügen", voice: "Sprache",
  chips: [
    { label: "Bild erstellen", prompt: "Erstelle ein filmisches Poster einer Glasstadt unter Polarlichtern", icon: "image" },
    { label: "Code schreiben", prompt: "Schreibe einen Debounce-Hook in TypeScript", icon: "code" },
    { label: "Recherchieren", prompt: "Fasse die Neuigkeiten dieser Woche zu offenen Modellen zusammen", icon: "globe" },
    { label: "Plan erstellen", prompt: "Plane einen Produktlaunch in vier Wochen", icon: "sparkles" },
  ],
  full_only: "{name} öffnet sich im vollständigen Workspace.", open_chat: "Chat öffnen", preview_badge: "Interaktive Vorschau",
  reply: "Das ist eine Vorschau des Genyxo-Workspace, daher hat {model} deine Nachricht noch nicht gelesen. Öffne den Chat, um sie wirklich zu senden – Unterhaltung, Modell und Credits bleiben an einem Ort.",
  reply_cta: "Im Genyxo Chat ausprobieren", copy: "Kopieren", copied: "Kopiert", retry: "Neu generieren", just_now: "jetzt", followup: "Mach daraus jetzt eine kurze Instagram-Caption",
  live: {
    title: "Gemini Live", listening: "Hört zu", thinking: "Denkt nach", speaking: "Spricht",
    user: "Hilf mir, unsere neue Cold-Brew-Linie zu benennen.",
    reply: "Wie wäre es mit „Slow Tide“? Das klingt ruhig und handwerklich – und erinnert an das lange, kalte Ziehen hinter jeder Flasche.",
    end: "Beenden", mute: "Stumm", muted: "Mikrofon stumm", camera: "Kamera", screen: "Bildschirm teilen",
  },
  action: {
    title: "E-Mail senden", via: "Gmail · Plugin-Aktion", pending: "Wartet auf deine Bestätigung", running: "Wird gesendet", done: "Gesendet", cancelled: "Abgebrochen",
    to: "An", subject: "Betreff", confirm: "Bestätigen und senden", cancel: "Abbrechen", sent: "Gerade zugestellt",
    after: "An 3 Personen aus deinem Gmail gesendet. Antworten markiere ich in diesem Chat.", cancelled_after: "Alles klar, nichts wurde gesendet. Der Entwurf bleibt hier, falls du es dir anders überlegst.",
  },
  chats: [
    { id: "launch", title: "Launchplan für eine Kaffeemarke", turn: {
      prompt: "Plane den Launch unserer neuen Cold-Brew-Linie. Nutze das angehängte Briefing.", model: "claude-opus-5.5", thought: 4,
      steps: [{ icon: "file", verb: "Gelesen", target: "brand-brief.pdf" }, { icon: "globe", verb: "Gesucht", target: "Benchmarks für Cold-Brew-Launches" }],
      blocks: [
        { type: "text", text: "Hier ist ein Vierwochenplan im Ton deines Briefings – ruhig, handwerklich und ein wenig verspielt." },
        { type: "list", items: ["Woche 1 – Teaser: Makroaufnahmen vom Brew, noch ohne Produktnamen.", "Woche 2 – Enthüllung: Launchfilm und eine limitierte erste Charge.", "Woche 3 – Verkostung: Pop-ups in drei Partnercafés.", "Woche 4 – Bindung: Abo-Angebot für Käufer der ersten Charge."] },
        { type: "text", text: "Soll ich als Nächstes das Skript für den Launchfilm schreiben?" },
      ] } },
    { id: "recap", title: "Launch-Zusammenfassung mailen", turn: {
      prompt: "Schick dem Team die Launch-Zusammenfassung aus meinem Gmail", model: "gemini-3.5-flash", thought: 3,
      steps: [{ icon: "plugins", verb: "Verbunden", target: "Gmail" }, { icon: "file", verb: "Gelesen", target: "Launchplan für eine Kaffeemarke" }],
      blocks: [
        { type: "text", text: "Hier ist der Entwurf. Nichts verlässt dein Postfach, bevor du bestätigst." },
        { type: "action", to: recipients, subject: "Slow Tide – Launchplan für die nächsten vier Wochen", body: "Hallo Team,\n\nder Cold-Brew-Launch läuft in vier Etappen: Teaser, Enthüllung, Verkostung und Bindung. Die Pop-ups starten in Woche drei – die Verkostungstermine stehen im gemeinsamen Kalender.\n\nDanke,\nGenyxo für Alex" },
      ] } },
    { id: "poster", title: "Poster: Glasstadt im Polarlicht", turn: {
      prompt: "Erstelle ein filmisches Poster einer Glasstadt unter Polarlichtern", model: "flux-2-dev", thought: 2,
      steps: [{ icon: "image", verb: "Komponiert", target: "16:9 · filmisches Licht" }],
      blocks: [{ type: "image", caption: "Glasstadt unter Polarlichtern · FLUX.2 Dev" }, { type: "text", text: "Ich habe die Skyline niedrig gehalten, damit das Polarlicht das Bild trägt. Soll ich eine Hochformat-Version für Stories machen?" }] } },
    { id: "hook", title: "Debounce-Hook in TypeScript", turn: {
      prompt: "Schreibe einen Debounce-Hook in TypeScript", model: "gpt-oss-120b", thought: 3,
      steps: [{ icon: "code", verb: "Bearbeitet", target: "use-debounce.ts" }],
      blocks: [{ ...hookCode }, { type: "text", text: "Der Timer startet bei jeder Änderung neu, sodass sich der Wert erst setzt, wenn der Nutzer aufhört zu tippen." }] } },
    { id: "research", title: "Offene Modelle – Wochenüberblick", turn: {
      prompt: "Fasse die Neuigkeiten dieser Woche zu offenen Modellen zusammen", model: "gemini-3.5-flash", thought: 5,
      steps: [{ icon: "globe", verb: "Gesucht", target: "Releases offener Modelle diese Woche" }, { icon: "globe", verb: "Gelesen", target: "4 Quellen" }],
      blocks: [
        { type: "text", text: "Drei Dinge sind diese Woche aufgefallen:" },
        { type: "list", items: ["Kleinere Modelle holen bei Reasoning-Benchmarks weiter auf.", "Mehr Releases erscheinen mit freizügigen Lizenzen für kommerzielle Nutzung.", "Tool-Nutzung und langer Kontext werden zum Standard."] },
        { type: "sources", items: ["Model Cards", "Release Notes", "Benchmarks", "Community-Foren"] },
      ] } },
  ],
};

const es: DemoCopy = {
  ...en,
  new_chat: "Nuevo chat", scheduled: "Programados", library: "Biblioteca", plugins: "Plugins", overview: "Resumen",
  recent: "Recientes", menu: "Menú", search: "Buscar chats", collapse: "Mostrar u ocultar barra lateral",
  welcome: "¿Qué creamos juntos?", welcome_sub: "Los mejores modelos, un solo saldo de créditos. Pregunta lo que quieras o elige un punto de partida.",
  placeholder: "Escribe a Genyxo…", credits: "créditos", add_credits: "Recargar",
  tab_chat: "Chat", tab_image: "Imagen", tab_video: "Vídeo", search_models: "Buscar modelos", auto: "Auto", auto_note: "El mejor modelo para cada mensaje",
  video_empty: "Los modelos de vídeo están en el espacio de trabajo completo.",
  thinking: "Pensando", thought: "Pensó {s} s", generating: "Generando imagen", stop: "Detener", send: "Enviar", add_files: "Añadir archivos", voice: "Voz",
  chips: [
    { label: "Crear una imagen", prompt: "Crea un póster cinematográfico de una ciudad de cristal bajo la aurora", icon: "image" },
    { label: "Escribir código", prompt: "Escribe un hook de debounce en TypeScript", icon: "code" },
    { label: "Investigar", prompt: "Resume las noticias de esta semana sobre modelos abiertos", icon: "globe" },
    { label: "Hacer un plan", prompt: "Planifica el lanzamiento de un producto en cuatro semanas", icon: "sparkles" },
  ],
  full_only: "{name} se abre en el espacio de trabajo completo.", open_chat: "Abrir chat", preview_badge: "Vista interactiva",
  reply: "Esta es una vista previa del espacio de trabajo de Genyxo, así que {model} aún no ha leído tu mensaje. Abre el chat para enviarlo de verdad: tu conversación, tu modelo y tus créditos siguen en un solo lugar.",
  reply_cta: "Probar en Genyxo Chat", copy: "Copiar", copied: "Copiado", retry: "Regenerar", just_now: "ahora", followup: "Ahora conviértelo en un texto corto para Instagram",
  live: {
    title: "Gemini Live", listening: "Escuchando", thinking: "Pensando", speaking: "Hablando",
    user: "Ayúdame a ponerle nombre a nuestra nueva línea de cold brew.",
    reply: "¿Qué tal «Slow Tide»? Suena sereno y artesanal, y evoca la larga infusión en frío detrás de cada botella.",
    end: "Colgar", mute: "Silenciar", muted: "Micrófono silenciado", camera: "Cámara", screen: "Compartir pantalla",
  },
  action: {
    title: "Enviar correo", via: "Gmail · acción de plugin", pending: "Necesita tu confirmación", running: "Enviando", done: "Enviado", cancelled: "Cancelado",
    to: "Para", subject: "Asunto", confirm: "Confirmar y enviar", cancel: "Cancelar", sent: "Entregado ahora mismo",
    after: "Enviado a 3 personas desde tu Gmail. Te avisaré en este chat si alguien responde.", cancelled_after: "De acuerdo, no se envió nada. El borrador sigue aquí por si cambias de idea.",
  },
  chats: [
    { id: "launch", title: "Plan de lanzamiento para una marca de café", turn: {
      prompt: "Planifica el lanzamiento de nuestra nueva línea de cold brew. Usa el briefing adjunto.", model: "claude-opus-5.5", thought: 4,
      steps: [{ icon: "file", verb: "Leído", target: "brand-brief.pdf" }, { icon: "globe", verb: "Buscado", target: "referencias de lanzamientos de cold brew" }],
      blocks: [
        { type: "text", text: "Aquí tienes un plan de cuatro semanas con el tono de tu briefing: sereno, artesanal y un poco juguetón." },
        { type: "list", items: ["Semana 1 - Intriga: planos macro de la bebida, aún sin nombre.", "Semana 2 - Revelación: vídeo de lanzamiento y una primera tanda limitada.", "Semana 3 - Degustación: pop-ups en tres cafeterías aliadas.", "Semana 4 - Fidelización: suscripción para quienes compraron la primera tanda."] },
        { type: "text", text: "¿Quieres que escriba ahora el guion del vídeo de lanzamiento?" },
      ] } },
    { id: "recap", title: "Enviar el resumen del lanzamiento", turn: {
      prompt: "Envía al equipo el resumen del lanzamiento desde mi Gmail", model: "gemini-3.5-flash", thought: 3,
      steps: [{ icon: "plugins", verb: "Conectado", target: "Gmail" }, { icon: "file", verb: "Leído", target: "Plan de lanzamiento para una marca de café" }],
      blocks: [
        { type: "text", text: "Aquí está el borrador. Nada sale de tu bandeja hasta que lo confirmes." },
        { type: "action", to: recipients, subject: "Slow Tide - plan de lanzamiento para las próximas cuatro semanas", body: "Hola, equipo:\n\nEl lanzamiento del cold brew tiene cuatro etapas: intriga, revelación, degustación y fidelización. Los pop-ups arrancan en la semana tres; los turnos de degustación están en el calendario compartido.\n\nGracias,\nGenyxo para Alex" },
      ] } },
    { id: "poster", title: "Póster de la ciudad de cristal", turn: {
      prompt: "Crea un póster cinematográfico de una ciudad de cristal bajo la aurora", model: "flux-2-dev", thought: 2,
      steps: [{ icon: "image", verb: "Compuesto", target: "16:9 · luz cinematográfica" }],
      blocks: [{ type: "image", caption: "Ciudad de cristal bajo la aurora · FLUX.2 Dev" }, { type: "text", text: "Mantuve el horizonte bajo para que la aurora domine el encuadre. ¿Hago una versión vertical para stories?" }] } },
    { id: "hook", title: "Hook de debounce en TypeScript", turn: {
      prompt: "Escribe un hook de debounce en TypeScript", model: "gpt-oss-120b", thought: 3,
      steps: [{ icon: "code", verb: "Editado", target: "use-debounce.ts" }],
      blocks: [{ ...hookCode }, { type: "text", text: "El temporizador se reinicia con cada cambio, así que el valor solo se fija cuando el usuario deja de escribir." }] } },
    { id: "research", title: "Modelos abiertos - resumen semanal", turn: {
      prompt: "Resume las noticias de esta semana sobre modelos abiertos", model: "gemini-3.5-flash", thought: 5,
      steps: [{ icon: "globe", verb: "Buscado", target: "lanzamientos de modelos abiertos esta semana" }, { icon: "globe", verb: "Leído", target: "4 fuentes" }],
      blocks: [
        { type: "text", text: "Esta semana destacaron tres cosas:" },
        { type: "list", items: ["Los modelos pequeños siguen acortando distancias en pruebas de razonamiento.", "Más lanzamientos llegan con licencias permisivas para uso comercial.", "El uso de herramientas y el contexto largo se vuelven estándar."] },
        { type: "sources", items: ["Fichas de modelos", "Notas de versión", "Benchmarks", "Foros de la comunidad"] },
      ] } },
  ],
};

const fr: DemoCopy = {
  ...en,
  new_chat: "Nouveau chat", scheduled: "Planifiés", library: "Bibliothèque", plugins: "Plugins", overview: "Vue d’ensemble",
  recent: "Récents", menu: "Menu", search: "Rechercher des chats", collapse: "Afficher ou masquer la barre latérale",
  welcome: "Que créons-nous ensemble ?", welcome_sub: "Les meilleurs modèles, un seul solde de crédits. Posez une question ou choisissez un point de départ.",
  placeholder: "Écrire à Genyxo…", credits: "crédits", add_credits: "Recharger",
  tab_chat: "Chat", tab_image: "Image", tab_video: "Vidéo", search_models: "Rechercher un modèle", auto: "Auto", auto_note: "Le meilleur modèle pour chaque message",
  video_empty: "Les modèles vidéo sont dans l’espace de travail complet.",
  thinking: "Réfléchit", thought: "A réfléchi {s} s", generating: "Génération de l’image", stop: "Arrêter", send: "Envoyer", add_files: "Ajouter des fichiers", voice: "Voix",
  chips: [
    { label: "Créer une image", prompt: "Crée une affiche cinématographique d’une ville de verre sous l’aurore boréale", icon: "image" },
    { label: "Écrire du code", prompt: "Écris un hook de debounce en TypeScript", icon: "code" },
    { label: "Rechercher", prompt: "Résume l’actualité de la semaine sur les modèles ouverts", icon: "globe" },
    { label: "Faire un plan", prompt: "Planifie le lancement d’un produit en quatre semaines", icon: "sparkles" },
  ],
  full_only: "{name} s’ouvre dans l’espace de travail complet.", open_chat: "Ouvrir le chat", preview_badge: "Aperçu interactif",
  reply: "Ceci est un aperçu de l’espace de travail Genyxo : {model} n’a donc pas encore lu votre message. Ouvrez le chat pour l’envoyer pour de vrai - conversation, modèle et crédits restent au même endroit.",
  reply_cta: "Essayer dans Genyxo Chat", copy: "Copier", copied: "Copié", retry: "Régénérer", just_now: "à l’instant", followup: "Transforme-le maintenant en courte légende Instagram",
  live: {
    title: "Gemini Live", listening: "Écoute", thinking: "Réfléchit", speaking: "Parle",
    user: "Aide-moi à trouver un nom pour notre nouvelle gamme de cold brew.",
    reply: "Que dirais-tu de « Slow Tide » ? Ça sonne calme et artisanal - et ça évoque la longue infusion à froid derrière chaque bouteille.",
    end: "Raccrocher", mute: "Couper le micro", muted: "Micro coupé", camera: "Caméra", screen: "Partager l’écran",
  },
  action: {
    title: "Envoyer l’e-mail", via: "Gmail · action de plugin", pending: "En attente de votre confirmation", running: "Envoi", done: "Envoyé", cancelled: "Annulé",
    to: "À", subject: "Objet", confirm: "Confirmer et envoyer", cancel: "Annuler", sent: "Distribué à l’instant",
    after: "Envoyé à 3 personnes depuis votre Gmail. Je signalerai les réponses dans ce chat.", cancelled_after: "D’accord, rien n’a été envoyé. Le brouillon reste ici si vous changez d’avis.",
  },
  chats: [
    { id: "launch", title: "Plan de lancement d’une marque de café", turn: {
      prompt: "Planifie le lancement de notre nouvelle gamme de cold brew. Utilise le brief joint.", model: "claude-opus-5.5", thought: 4,
      steps: [{ icon: "file", verb: "Lu", target: "brand-brief.pdf" }, { icon: "globe", verb: "Recherché", target: "repères de lancements de cold brew" }],
      blocks: [
        { type: "text", text: "Voici un plan sur quatre semaines, dans le ton de votre brief : calme, artisanal et un brin joueur." },
        { type: "list", items: ["Semaine 1 - Teasing : gros plans de la boisson, sans nom de produit.", "Semaine 2 - Révélation : film de lancement et première série limitée.", "Semaine 3 - Dégustation : pop-ups dans trois cafés partenaires.", "Semaine 4 - Fidélisation : abonnement pour les acheteurs de la première série."] },
        { type: "text", text: "Je rédige ensuite le script du film de lancement ?" },
      ] } },
    { id: "recap", title: "Envoyer le récap du lancement", turn: {
      prompt: "Envoie le récap du lancement à l’équipe depuis mon Gmail", model: "gemini-3.5-flash", thought: 3,
      steps: [{ icon: "plugins", verb: "Connecté", target: "Gmail" }, { icon: "file", verb: "Lu", target: "Plan de lancement d’une marque de café" }],
      blocks: [
        { type: "text", text: "Voici le brouillon. Rien ne quitte votre boîte avant votre confirmation." },
        { type: "action", to: recipients, subject: "Slow Tide - plan de lancement des quatre prochaines semaines", body: "Bonjour à tous,\n\nLe lancement du cold brew se déroule en quatre temps : teasing, révélation, dégustation et fidélisation. Les pop-ups démarrent en semaine trois - les créneaux de dégustation sont dans le calendrier partagé.\n\nMerci,\nGenyxo pour Alex" },
      ] } },
    { id: "poster", title: "Affiche de la ville de verre", turn: {
      prompt: "Crée une affiche cinématographique d’une ville de verre sous l’aurore boréale", model: "flux-2-dev", thought: 2,
      steps: [{ icon: "image", verb: "Composé", target: "16:9 · lumière cinématographique" }],
      blocks: [{ type: "image", caption: "Ville de verre sous l’aurore boréale · FLUX.2 Dev" }, { type: "text", text: "J’ai gardé la ligne d’horizon basse pour que l’aurore porte l’image. Une version verticale pour les stories ?" }] } },
    { id: "hook", title: "Hook de debounce en TypeScript", turn: {
      prompt: "Écris un hook de debounce en TypeScript", model: "gpt-oss-120b", thought: 3,
      steps: [{ icon: "code", verb: "Modifié", target: "use-debounce.ts" }],
      blocks: [{ ...hookCode }, { type: "text", text: "Le minuteur repart à chaque modification : la valeur ne se fixe que lorsque l’utilisateur arrête de taper." }] } },
    { id: "research", title: "Modèles ouverts - résumé de la semaine", turn: {
      prompt: "Résume l’actualité de la semaine sur les modèles ouverts", model: "gemini-3.5-flash", thought: 5,
      steps: [{ icon: "globe", verb: "Recherché", target: "sorties de modèles ouverts cette semaine" }, { icon: "globe", verb: "Lu", target: "4 sources" }],
      blocks: [
        { type: "text", text: "Trois choses ressortent cette semaine :" },
        { type: "list", items: ["Les petits modèles continuent de rattraper leur retard en raisonnement.", "Davantage de sorties arrivent avec des licences permissives pour l’usage commercial.", "L’usage d’outils et le contexte long deviennent la norme."] },
        { type: "sources", items: ["Fiches de modèles", "Notes de version", "Benchmarks", "Forums communautaires"] },
      ] } },
  ],
};

const copies: Record<string, DemoCopy> = { en, uk, de, es, fr };
export const demoCopy = (lang: string): DemoCopy => copies[lang] ?? en;
export const fill = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));

// Timing (ms) for a replayed turn. Everything visible is a pure function of the
// time elapsed since the turn started, so the view can be re-rendered anywhere.
export const timing = { think: 900, step: 650, charMs: 14, line: 110, image: 2600, blockGap: 160 };

export function blockDuration(block: DemoBlock) {
  switch (block.type) {
    case "text": return block.text.length * timing.charMs;
    case "list": return block.items.join("").length * timing.charMs + block.items.length * 120;
    case "code": return block.lines.length * timing.line + 300;
    case "image": return timing.image;
    case "sources": return block.items.length * 140;
    case "cta": return block.text.length * timing.charMs + 300;
    case "action": return 900;
  }
}
export const stepsDuration = (turn: DemoTurn) => timing.think + turn.steps.length * timing.step;
export const turnDuration = (turn: DemoTurn) => stepsDuration(turn) + turn.blocks.reduce((sum, block) => sum + blockDuration(block) + timing.blockGap, 0);
