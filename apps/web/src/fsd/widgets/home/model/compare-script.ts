// Content for the landing page's model comparison and "what's free" sections.
// The comparison replays written answers in each model's usual style; nothing
// is sent to a model and no credits are used. Free models mirror the chat
// picker and the backend price list (cost 0), checked when this was written.

export type CompareModelId = "gemini" | "gptoss" | "nemotron";
export interface CompareModel { id: CompareModelId; name: string; provider: string; logo: string; mono?: boolean; delay: number; charMs: number; thinks?: boolean }

/** Order, speed and "thinking" time give each column its own rhythm. */
export const compareModels: CompareModel[] = [
  { id: "gemini", name: "Gemini 3.5 Flash", provider: "Google", logo: "/images/models/gemini.svg", delay: 450, charMs: 11 },
  { id: "gptoss", name: "GPT-OSS 120B", provider: "OpenAI · open weights", logo: "/images/models/openai.svg", mono: true, delay: 750, charMs: 15 },
  { id: "nemotron", name: "Nemotron 3 Ultra", provider: "NVIDIA", logo: "/images/models/nvidia-nemotron.svg", delay: 1700, charMs: 13, thinks: true },
];

export interface CompareCopy {
  tags: Record<CompareModelId, string>;
  thought: string;
  questions: { chip: string; prompt: string; answers: Record<CompareModelId, string> }[];
}

const en: CompareCopy = {
  tags: { gemini: "Fast · to the point", gptoss: "Structured · practical", nemotron: "Reasons first · thorough" },
  thought: "Thought for 2s",
  questions: [
    { chip: "Explain", prompt: "Explain black holes to a ten-year-old.", answers: {
      gemini: "Imagine a cosmic drain. A black hole is a place where gravity pulls so hard that nothing — not even light — can climb back out. That's why it looks black.",
      gptoss: "1. A huge star runs out of fuel.\n2. It collapses into a tiny, super-heavy point.\n3. Its pull becomes so strong that light can't escape.\nResult: a black hole.",
      nemotron: "Think of a trampoline with a bowling ball in the middle — everything rolls toward it. A black hole is a ball so heavy the dip never ends, so whatever falls in, including light, can't roll back out.",
    } },
    { chip: "Create", prompt: "Write a tagline for our new cold brew.", answers: {
      gemini: "Slow brewed. Fast loved.",
      gptoss: "Options:\n• Patience, poured cold.\n• 18 hours in the making. 18 seconds to fall for it.\n• Cold brew, no shortcuts.",
      nemotron: "Your brand sounds calm and crafted, so I'd lean into time: \"Steeped all night, ready by sunrise.\" It turns the slow process into the reason to buy.",
    } },
    { chip: "Debug", prompt: "Why does my React list re-render on every keystroke?", answers: {
      gemini: "Your input state probably lives in the same component as the list, so every keystroke re-renders both. Move the input into its own component or memoize the list with `React.memo`.",
      gptoss: "Check three things:\n1. State lives above the list → split components.\n2. New object or function props each render → `useMemo` / `useCallback`.\n3. Unstable keys → use stable ids, not indexes.",
      nemotron: "The keystroke updates state, so React re-renders that component and every child that isn't memoized. If the list receives a freshly created array or callback each time, even `React.memo` can't skip it — stabilise those props first.",
    } },
  ],
};

const uk: CompareCopy = {
  tags: { gemini: "Швидко · по суті", gptoss: "Структуровано · практично", nemotron: "Спершу міркує · ґрунтовно" },
  thought: "Думав 2 с",
  questions: [
    { chip: "Пояснити", prompt: "Поясни десятирічній дитині, що таке чорна діра.", answers: {
      gemini: "Уяви космічний злив. Чорна діра — це місце, де гравітація тягне так сильно, що ніщо, навіть світло, не може вибратися назад. Тому вона й виглядає чорною.",
      gptoss: "1. Величезна зоря вигорає.\n2. Вона стискається в крихітну, надважку точку.\n3. Її тяжіння стає таким сильним, що світло не може втекти.\nРезультат: чорна діра.",
      nemotron: "Уяви батут із кулею для боулінгу посередині — усе котиться до неї. Чорна діра — це куля настільки важка, що заглибина не має дна, тож усе, що туди потрапило, навіть світло, не викотиться назад.",
    } },
    { chip: "Створити", prompt: "Напиши слоган для нашого нового колд-брю.", answers: {
      gemini: "Вариться повільно. Закохує швидко.",
      gptoss: "Варіанти:\n• Терпіння, налите холодним.\n• 18 годин настоювання. 18 секунд, щоб закохатися.\n• Колд-брю без поспіху.",
      nemotron: "Ваш бренд звучить спокійно й майстерно, тож я зробив би ставку на час: «Настоюється всю ніч, готовий до світанку». Повільний процес стає причиною купити.",
    } },
    { chip: "Налагодити", prompt: "Чому мій список у React перерендерюється на кожне натискання клавіші?", answers: {
      gemini: "Ймовірно, стан поля вводу живе в тому ж компоненті, що й список, тож кожне натискання перерендерює обидва. Винесіть поле в окремий компонент або обгорніть список у `React.memo`.",
      gptoss: "Перевірте три речі:\n1. Стан вище за список → розділіть компоненти.\n2. Нові об'єкти чи функції в пропсах щоразу → `useMemo` / `useCallback`.\n3. Нестабільні ключі → стабільні id, а не індекси.",
      nemotron: "Натискання оновлює стан, тож React перерендерює цей компонент і кожну дочірню частину без мемоізації. Якщо список щоразу отримує новий масив чи колбек, навіть `React.memo` не допоможе — спершу стабілізуйте ці пропси.",
    } },
  ],
};

const de: CompareCopy = {
  tags: { gemini: "Schnell · auf den Punkt", gptoss: "Strukturiert · praktisch", nemotron: "Denkt zuerst · gründlich" },
  thought: "2 s nachgedacht",
  questions: [
    { chip: "Erklären", prompt: "Erkläre einem Zehnjährigen, was ein Schwarzes Loch ist.", answers: {
      gemini: "Stell dir einen kosmischen Abfluss vor. Ein Schwarzes Loch zieht so stark, dass nichts – nicht einmal Licht – wieder herauskommt. Darum sieht es schwarz aus.",
      gptoss: "1. Ein riesiger Stern verbrennt seinen Brennstoff.\n2. Er stürzt zu einem winzigen, extrem schweren Punkt zusammen.\n3. Seine Anziehung ist so stark, dass Licht nicht entkommt.\nErgebnis: ein Schwarzes Loch.",
      nemotron: "Denk an ein Trampolin mit einer Bowlingkugel in der Mitte – alles rollt zu ihr hin. Ein Schwarzes Loch ist eine so schwere Kugel, dass die Mulde nie endet: Was hineinfällt, auch Licht, rollt nicht mehr heraus.",
    } },
    { chip: "Kreativ", prompt: "Schreib einen Slogan für unseren neuen Cold Brew.", answers: {
      gemini: "Langsam gebraut. Schnell geliebt.",
      gptoss: "Optionen:\n• Geduld, kalt serviert.\n• 18 Stunden Zeit. 18 Sekunden zum Verlieben.\n• Cold Brew ohne Abkürzungen.",
      nemotron: "Eure Marke klingt ruhig und handwerklich, also würde ich auf Zeit setzen: „Die ganze Nacht gezogen, bereit zum Sonnenaufgang.“ So wird der langsame Prozess zum Kaufgrund.",
    } },
    { chip: "Debuggen", prompt: "Warum rendert meine React-Liste bei jedem Tastendruck neu?", answers: {
      gemini: "Wahrscheinlich liegt der Eingabe-State in derselben Komponente wie die Liste, also rendert jeder Tastendruck beides neu. Lagere das Feld aus oder memoisiere die Liste mit `React.memo`.",
      gptoss: "Prüfe drei Dinge:\n1. State liegt über der Liste → Komponenten trennen.\n2. Neue Objekte oder Funktionen als Props → `useMemo` / `useCallback`.\n3. Instabile Keys → stabile IDs statt Indizes.",
      nemotron: "Der Tastendruck ändert den State, also rendert React diese Komponente und jedes nicht memoisierte Kind neu. Bekommt die Liste jedes Mal ein neues Array oder Callback, hilft selbst `React.memo` nicht – stabilisiere zuerst diese Props.",
    } },
  ],
};

const es: CompareCopy = {
  tags: { gemini: "Rápido · al grano", gptoss: "Estructurado · práctico", nemotron: "Razona primero · a fondo" },
  thought: "Pensó 2 s",
  questions: [
    { chip: "Explicar", prompt: "Explícale a un niño de diez años qué es un agujero negro.", answers: {
      gemini: "Imagina un desagüe cósmico. Un agujero negro tira con tanta fuerza que nada, ni siquiera la luz, puede volver a salir. Por eso se ve negro.",
      gptoss: "1. Una estrella enorme se queda sin combustible.\n2. Se colapsa en un punto diminuto y pesadísimo.\n3. Su atracción es tan fuerte que la luz no escapa.\nResultado: un agujero negro.",
      nemotron: "Piensa en una cama elástica con una bola de bolos en el centro: todo rueda hacia ella. Un agujero negro es una bola tan pesada que el hundimiento no tiene fondo, así que lo que cae, incluso la luz, ya no vuelve.",
    } },
    { chip: "Crear", prompt: "Escribe un eslogan para nuestro nuevo cold brew.", answers: {
      gemini: "Preparado despacio. Amado al instante.",
      gptoss: "Opciones:\n• Paciencia, servida en frío.\n• 18 horas de espera. 18 segundos para enamorarte.\n• Cold brew sin atajos.",
      nemotron: "Tu marca suena serena y artesanal, así que apostaría por el tiempo: «Infusionado toda la noche, listo al amanecer». Convierte el proceso lento en la razón para comprar.",
    } },
    { chip: "Depurar", prompt: "¿Por qué mi lista de React se vuelve a renderizar con cada tecla?", answers: {
      gemini: "Seguramente el estado del input vive en el mismo componente que la lista, así que cada tecla renderiza ambos. Saca el input a su propio componente o memoriza la lista con `React.memo`.",
      gptoss: "Revisa tres cosas:\n1. El estado está por encima de la lista → separa componentes.\n2. Props con objetos o funciones nuevos → `useMemo` / `useCallback`.\n3. Keys inestables → ids estables, no índices.",
      nemotron: "La tecla actualiza el estado, así que React vuelve a renderizar ese componente y cada hijo sin memorizar. Si la lista recibe un array o callback nuevo cada vez, ni `React.memo` puede evitarlo: estabiliza primero esas props.",
    } },
  ],
};

const fr: CompareCopy = {
  tags: { gemini: "Rapide · droit au but", gptoss: "Structuré · pratique", nemotron: "Raisonne d’abord · approfondi" },
  thought: "A réfléchi 2 s",
  questions: [
    { chip: "Expliquer", prompt: "Explique à un enfant de dix ans ce qu’est un trou noir.", answers: {
      gemini: "Imagine une bonde cosmique. Un trou noir attire si fort que rien, pas même la lumière, ne peut en ressortir. C’est pour ça qu’il paraît noir.",
      gptoss: "1. Une étoile géante épuise son carburant.\n2. Elle s’effondre en un point minuscule et ultra-lourd.\n3. Son attraction devient si forte que la lumière ne s’échappe plus.\nRésultat : un trou noir.",
      nemotron: "Pense à un trampoline avec une boule de bowling au milieu : tout roule vers elle. Un trou noir, c’est une boule si lourde que le creux n’a pas de fond — ce qui y tombe, même la lumière, ne remonte jamais.",
    } },
    { chip: "Créer", prompt: "Écris un slogan pour notre nouveau cold brew.", answers: {
      gemini: "Infusé lentement. Adoré instantanément.",
      gptoss: "Options :\n• La patience, servie froide.\n• 18 heures d’infusion. 18 secondes pour craquer.\n• Le cold brew, sans raccourci.",
      nemotron: "Votre marque sonne calme et artisanale, alors je miserais sur le temps : « Infusé toute la nuit, prêt à l’aube. » La lenteur du procédé devient la raison d’acheter.",
    } },
    { chip: "Déboguer", prompt: "Pourquoi ma liste React se re-rend-elle à chaque frappe ?", answers: {
      gemini: "L’état du champ vit sans doute dans le même composant que la liste, donc chaque frappe re-rend les deux. Sortez le champ dans son propre composant ou mémoïsez la liste avec `React.memo`.",
      gptoss: "Vérifiez trois points :\n1. L’état est au-dessus de la liste → séparez les composants.\n2. Nouveaux objets ou fonctions en props → `useMemo` / `useCallback`.\n3. Clés instables → des id stables, pas des index.",
      nemotron: "La frappe met à jour l’état, donc React re-rend ce composant et chaque enfant non mémoïsé. Si la liste reçoit un nouveau tableau ou callback à chaque fois, même `React.memo` ne peut rien : stabilisez d’abord ces props.",
    } },
  ],
};

const copies: Record<string, CompareCopy> = { en, uk, de, es, fr };
export const compareCopy = (lang: string): CompareCopy => copies[lang] ?? en;

export type FreeModel = { name: string; logo: string; mono?: boolean };
const L = (file: string) => `/images/models/${file}.svg`;

/** Chat models in the picker that cost 0 credits (backend pricing.service). */
export const freeChatModels: FreeModel[] = [
  { name: "Gemini 3.5 Flash", logo: L("gemini") }, { name: "Gemini 3.5 Flash-Lite", logo: L("gemini") },
  { name: "Gemini 2.5 Flash", logo: L("gemini") }, { name: "Gemini 3.1 Flash-Lite", logo: L("gemini") },
  { name: "GPT-OSS 120B", logo: L("openai"), mono: true }, { name: "GPT-OSS 20B", logo: L("openai"), mono: true },
  { name: "Qwen 3.8", logo: L("qwen"), mono: true }, { name: "Qwen 2.5 Coder", logo: L("qwen"), mono: true },
  { name: "Llama 3.3 70B", logo: L("meta") }, { name: "Llama 4 Scout", logo: L("meta") },
  { name: "Mistral Large 4", logo: L("mistral") }, { name: "Mistral Small 3.1", logo: L("mistral") },
  { name: "MiniMax M3.1 Flash", logo: "/images/minimax-color.svg" }, { name: "Step 5", logo: "/images/stepfun-color.svg" },
  { name: "GLM 4.7 Flash", logo: "/images/zai-mark.svg", mono: true },
  { name: "Nemotron 3 Ultra", logo: L("nvidia-nemotron") }, { name: "Nemotron 3.5 Super", logo: L("nvidia-nemotron") },
  { name: "Nemotron 3.5 Lightning", logo: L("nvidia-nemotron") }, { name: "Nemotron 3 Nano Omni", logo: L("nvidia-nemotron") },
  { name: "Nemotron 3.5 Bolt", logo: L("nvidia-nemotron") }, { name: "Gemma 4", logo: "/images/gemma-color.svg" },
  { name: "Granite 4.0 Micro", logo: "/images/ibm-mark.svg" }, { name: "Flint 1.0", logo: "/images/model-open.svg" },
  { name: "LFM 3", logo: "/images/liquid-mark.svg" },
];

/** Image models in the picker that cost 0 credits. */
export const freeImageModels: FreeModel[] = [
  { name: "FLUX.2 Dev", logo: "/images/flux-mark.svg", mono: true }, { name: "Lucid Origin", logo: "/images/leonardo-mark.png" },
  { name: "FLUX.2 Klein 9B", logo: "/images/flux-mark.svg", mono: true }, { name: "Phoenix 1.0", logo: "/images/leonardo-mark.png" },
  { name: "FLUX.2 Klein 4B", logo: "/images/flux-mark.svg", mono: true }, { name: "FLUX.1 Schnell", logo: "/images/flux-mark.svg", mono: true },
];
