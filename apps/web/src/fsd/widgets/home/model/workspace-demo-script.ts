// Scripted content for the interactive workspace preview on the landing page.
// Nothing here is sent to a model: the preview replays these turns and answers
// any typed prompt with an invitation to open the real chat.

export type DemoModelTab = "chat" | "image" | "video";
export interface DemoModel { id: string; name: string; provider: string; logo: string; tab: DemoModelTab; mono?: boolean }

export const demoModels: DemoModel[] = [
  { id: "gemini-3.5-flash", name: "Gemini 3.5 Flash", provider: "Gemini", logo: "/images/models/gemini.svg", tab: "chat" },
  { id: "gemini-3.5-flash-lite", name: "Gemini 3.5 Flash-Lite", provider: "Gemini", logo: "/images/models/gemini.svg", tab: "chat" },
  { id: "claude-sonnet-4.6", name: "Claude Sonnet 4.6", provider: "Claude", logo: "/images/models/claude-ai.svg", tab: "chat" },
  { id: "gpt-oss-120b", name: "GPT-OSS 120B", provider: "OpenAI", logo: "/images/models/openai.svg", tab: "chat", mono: true },
  { id: "qwen-3.8", name: "Qwen 3.8", provider: "Qwen", logo: "/images/models/qwen.svg", tab: "chat", mono: true },
  { id: "nemotron-3-ultra", name: "Nemotron 3 Ultra", provider: "NVIDIA", logo: "/images/models/nvidia-nemotron.svg", tab: "chat" },
  { id: "flux-2-dev", name: "FLUX.2 Dev", provider: "FLUX", logo: "/images/flux-mark.svg", tab: "image", mono: true },
  { id: "flux-1-schnell", name: "FLUX.1 Schnell", provider: "FLUX", logo: "/images/flux-mark.svg", tab: "image", mono: true },
];

export type DemoStep = { icon: "file" | "globe" | "code" | "image" | "mail" | "plugins"; verb: string; target: string };
export type DemoBlock =
  | { type: "text"; text: string }
  | { type: "list"; items: string[] }
  | { type: "code"; file: string; added: number; removed: number; lines: { text: string; kind?: "add" | "del" }[] }
  | { type: "image"; caption: string }
  | { type: "sources"; items: string[] }
  | { type: "cta"; text: string; label: string }
  | { type: "action"; to: string[]; subject: string; body: string };
export interface DemoTurn { prompt: string; model: string; thought: number; steps: DemoStep[]; blocks: DemoBlock[] }
export interface DemoChat { id: string; title: string; turn: DemoTurn }

export interface DemoCopy {
  brand: string; new_chat: string; scheduled: string; library: string; plugins: string; overview: string; recent: string; menu: string;
  search: string; collapse: string; welcome: string; welcome_sub: string; placeholder: string; credits: string; add_credits: string;
  tab_chat: string; tab_image: string; tab_video: string; search_models: string; auto: string; auto_note: string; video_empty: string;
  thinking: string; thought: string; generating: string; stop: string; send: string; add_files: string; voice: string;
  chips: { label: string; prompt: string; icon: "image" | "code" | "globe" | "sparkles" }[];
  full_only: string; open_chat: string; preview_badge: string; reply: string; reply_cta: string; copy: string; copied: string; retry: string;
  just_now: string; followup: string; chats: DemoChat[];
  live: { title: string; listening: string; thinking: string; speaking: string; user: string; reply: string; end: string; mute: string; camera: string; screen: string };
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
  reply: "This is a preview of the Genyxo workspace, so {model} hasn't read your message yet. Open the chat to send it for real — your conversation, model and credits stay in one place.",
  reply_cta: "Try it in Genyxo Chat", copy: "Copy", copied: "Copied", retry: "Regenerate", just_now: "now", followup: "Now turn it into a short Instagram caption",
  live: {
    title: "Gemini Live", listening: "Listening", thinking: "Thinking", speaking: "Speaking",
    user: "Help me name our new cold brew line.",
    reply: "How about “Slow Tide”? It sounds calm and crafted — and it hints at the long, cold steep behind every bottle.",
    end: "End", mute: "Mute", camera: "Camera", screen: "Share screen",
  },
  action: {
    title: "Send email", via: "Gmail · plugin action", pending: "Needs your confirmation", running: "Sending", done: "Sent", cancelled: "Cancelled",
    to: "To", subject: "Subject", confirm: "Confirm and send", cancel: "Cancel", sent: "Delivered just now",
    after: "Sent to 3 people from your Gmail. I'll flag any replies in this chat.", cancelled_after: "Okay, nothing was sent. The draft stays here if you change your mind.",
  },
  chats: [
    { id: "launch", title: "Launch plan for a coffee brand", turn: {
      prompt: "Plan the launch of our new cold-brew line. Use the brief I attached.", model: "claude-sonnet-4.6", thought: 4,
      steps: [{ icon: "file", verb: "Read", target: "brand-brief.pdf" }, { icon: "globe", verb: "Searched", target: "cold brew launch benchmarks" }],
      blocks: [
        { type: "text", text: "Here's a four-week plan built around the tone in your brief — calm, crafted and a little playful." },
        { type: "list", items: ["Week 1 — Tease: macro shots of the brew, no product name yet.", "Week 2 — Reveal: launch film and a limited first batch.", "Week 3 — Taste: pop-up tastings in three partner cafés.", "Week 4 — Stay: subscription offer for first-batch buyers."] },
        { type: "text", text: "Want me to draft the launch film script next?" },
      ] } },
    { id: "recap", title: "Email the launch recap", turn: {
      prompt: "Email the launch recap to the team from my Gmail", model: "gemini-3.5-flash", thought: 3,
      steps: [{ icon: "plugins", verb: "Connected", target: "Gmail" }, { icon: "file", verb: "Read", target: "Launch plan for a coffee brand" }],
      blocks: [
        { type: "text", text: "Here's the draft. Nothing leaves your inbox until you confirm." },
        { type: "action", to: ["maya@example.com", "leo@example.com", "team@example.com"], subject: "Slow Tide — launch plan for the next four weeks", body: "Hi team,\n\nThe cold brew launch runs in four beats: tease, reveal, taste and stay. Pop-ups go live in week three — tasting slots are in the shared calendar.\n\nThanks,\nGenyxo for Alex" },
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
    { id: "research", title: "Open models — weekly digest", turn: {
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
  reply: "Це попередній перегляд робочого простору Genyxo, тож {model} ще не прочитала ваше повідомлення. Відкрийте чат, щоб надіслати його по-справжньому — розмова, модель і кредити залишаться в одному місці.",
  reply_cta: "Спробувати в Genyxo Chat", copy: "Копіювати", copied: "Скопійовано", retry: "Згенерувати ще", just_now: "щойно", followup: "Тепер зроби з цього короткий підпис для Instagram",
  live: {
    title: "Gemini Live", listening: "Слухає", thinking: "Думає", speaking: "Говорить",
    user: "Допоможи назвати нашу нову лінійку колд-брю.",
    reply: "Як щодо «Slow Tide»? Звучить спокійно й майстерно — і натякає на довге холодне настоювання в кожній пляшці.",
    end: "Завершити", mute: "Вимкнути мікрофон", camera: "Камера", screen: "Показати екран",
  },
  action: {
    title: "Надіслати лист", via: "Gmail · дія плагіна", pending: "Потрібне ваше підтвердження", running: "Надсилання", done: "Надіслано", cancelled: "Скасовано",
    to: "Кому", subject: "Тема", confirm: "Підтвердити й надіслати", cancel: "Скасувати", sent: "Доставлено щойно",
    after: "Надіслано 3 людям з вашого Gmail. Я позначу відповіді в цьому чаті.", cancelled_after: "Гаразд, нічого не надіслано. Чернетка лишається тут.",
  },
  chats: [
    { id: "launch", title: "План запуску кавового бренду", turn: {
      prompt: "Сплануй запуск нашої нової лінійки колд-брю. Використай бриф, який я додав.", model: "claude-sonnet-4.6", thought: 4,
      steps: [{ icon: "file", verb: "Прочитав", target: "brand-brief.pdf" }, { icon: "globe", verb: "Знайшов", target: "бенчмарки запусків колд-брю" }],
      blocks: [
        { type: "text", text: "Ось чотиритижневий план у тоні вашого брифу — спокійно, майстерно й трохи грайливо." },
        { type: "list", items: ["Тиждень 1 — Інтрига: макрозйомка напою, без назви продукту.", "Тиждень 2 — Розкриття: запусковий ролик і лімітована перша партія.", "Тиждень 3 — Дегустація: поп-ап у трьох кав'ярнях-партнерах.", "Тиждень 4 — Утримання: підписка для покупців першої партії."] },
        { type: "text", text: "Підготувати сценарій запускового ролика?" },
      ] } },
    { id: "recap", title: "Лист із підсумком запуску", turn: {
      prompt: "Надішли команді підсумок запуску з мого Gmail", model: "gemini-3.5-flash", thought: 3,
      steps: [{ icon: "plugins", verb: "Підключив", target: "Gmail" }, { icon: "file", verb: "Прочитав", target: "План запуску кавового бренду" }],
      blocks: [
        { type: "text", text: "Ось чернетка. Нічого не буде надіслано, доки ви не підтвердите." },
        { type: "action", to: ["maya@example.com", "leo@example.com", "team@example.com"], subject: "Slow Tide — план запуску на чотири тижні", body: "Привіт, команда!\n\nЗапуск колд-брю має чотири етапи: інтрига, розкриття, дегустація й утримання. Поп-апи стартують на третьому тижні — слоти дегустацій у спільному календарі.\n\nДякую,\nGenyxo для Олекса" },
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
    { id: "research", title: "Відкриті моделі — дайджест тижня", turn: {
      prompt: "Підсумуй новини тижня про відкриті моделі", model: "gemini-3.5-flash", thought: 5,
      steps: [{ icon: "globe", verb: "Знайшов", target: "релізи відкритих моделей цього тижня" }, { icon: "globe", verb: "Прочитав", target: "4 джерела" }],
      blocks: [
        { type: "text", text: "Цього тижня вирізнилися три речі:" },
        { type: "list", items: ["Менші моделі й далі наздоганяють великі в тестах на міркування.", "Більше релізів виходить із дозвільними ліцензіями для комерції.", "Інструменти й довгий контекст стають стандартом."] },
        { type: "sources", items: ["Картки моделей", "Нотатки релізів", "Бенчмарки", "Форуми спільноти"] },
      ] } },
  ],
};

const copies: Record<string, DemoCopy> = { en, uk };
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
