// Content for the landing page's model comparison and "what's free" sections.
// The comparison replays answers written in each model's usual style; nothing
// is sent to a model and no credits are used. Prices mirror the backend price
// list (pricing.service), and free models mirror the chat picker (cost 0).

type CompareModelId = "gemini" | "claude" | "gpt";
export interface CompareModel { id: CompareModelId; name: string; provider: string; logo: string; credits: number; mono?: boolean; delay: number; charMs: number; thinks?: boolean }

/** Order, speed and "thinking" time give each column its own rhythm. */
export const compareModels: CompareModel[] = [
  { id: "gemini", name: "Gemini 4 Helium", provider: "Google", logo: "/images/models/gemini.svg", credits: 30, delay: 380, charMs: 9 },
  { id: "claude", name: "Claude Opus 5.6", provider: "Anthropic", logo: "/images/models/claude-ai.svg", credits: 75, delay: 1700, charMs: 13, thinks: true },
  { id: "gpt", name: "GPT-6.2 Sol", provider: "OpenAI", logo: "/images/models/openai.svg", credits: 40, mono: true, delay: 750, charMs: 11 },
];

export interface CompareCopy {
  tags: Record<CompareModelId, string>;
  /** What each model is the best pick for. */
  best: Record<CompareModelId, string>;
  thought: string;
  /** Unit after the price, per message. */
  perMessage: string;
  questions: { chip: string; prompt: string; answers: Record<CompareModelId, string> }[];
}

const en: CompareCopy = {
  tags: { gemini: "Fast · multimodal", claude: "Deep reasoning · careful", gpt: "Versatile · structured" },
  best: { gemini: "Everyday tasks, files, audio and video", claude: "Hard problems, code review, long writing", gpt: "Coding, plans and step-by-step work" },
  thought: "Thought for 3s",
  perMessage: "cr / msg",
  questions: [
    { chip: "Explain", prompt: "Explain black holes to a ten-year-old.", answers: {
      gemini: "A black hole is a spot in space where gravity is so strong that nothing - not even light - can get out. It forms when a giant star collapses.\nFun fact: squeeze Earth into a black hole and it would be smaller than a marble.",
      claude: "Imagine a trampoline with a bowling ball in the middle: everything nearby rolls toward it. A black hole is a ball so heavy the dip never ends - once something crosses a certain edge, even light can't climb back out. That's why we can't see one directly; we find them by watching stars swirl around them.",
      gpt: "Here's the short version:\n1. A huge star runs out of fuel.\n2. Gravity crushes it into a tiny, super-dense point.\n3. Close to it, the pull is so strong that light can't escape.\nThat invisible zone is a black hole. Want a simple drawing to explain it in class?",
    } },
    { chip: "Create", prompt: "Write a tagline for our new cold brew.", answers: {
      gemini: "Slow brewed. Fast loved.\nAlso works: \"Cold. Smooth. Worth the wait.\"",
      claude: "If your brand feels calm and crafted, lean into time: \"Steeped all night. Ready by sunrise.\" It turns the 18-hour process into the reason to buy, and it reads well on a can. Tell me who it's for and I'll tune the tone.",
      gpt: "Three directions:\n• Craft: \"Patience, poured cold.\"\n• Energy: \"Smooth start, no crash.\"\n• Playful: \"18 hours to make. 18 seconds to love.\"\nPick one and I'll draft the can copy.",
    } },
    { chip: "Debug", prompt: "Why does my React list re-render on every keystroke?", answers: {
      gemini: "The input's state probably lives in the same component as the list, so each keystroke re-renders both. Move the input into its own component, or wrap the list in `React.memo`.",
      claude: "Each keystroke updates state, so React re-renders that component and every child that isn't memoized. The catch: if the list gets a new array or callback on every render, even `React.memo` can't skip it. Stabilise those props with `useMemo` and `useCallback` first, then memoize the list.",
      gpt: "Check in this order:\n1. State above the list → move the input into its own component.\n2. New props each render → `useMemo` / `useCallback`.\n3. Unstable keys → use ids, not indexes.\nConfirm with React DevTools → Profiler → \"Why did this render?\"",
    } },
  ],
};

const uk: CompareCopy = {
  tags: { gemini: "Швидко · мультимодально", claude: "Глибоко міркує · уважно", gpt: "Універсально · структуровано" },
  best: { gemini: "Щоденні задачі, файли, аудіо й відео", claude: "Складні задачі, рев'ю коду, довгі тексти", gpt: "Код, плани й покрокова робота" },
  thought: "Думав 3 с",
  perMessage: "кр / повід.",
  questions: [
    { chip: "Пояснити", prompt: "Поясни десятирічній дитині, що таке чорна діра.", answers: {
      gemini: "Чорна діра - це місце в космосі, де гравітація така сильна, що звідти ніщо не може вибратися, навіть світло. Вона з'являється, коли велетенська зоря стискається.\nЦікавий факт: якби Землю стиснули в чорну діру, вона була б меншою за кульку.",
      claude: "Уяви батут із кулею для боулінгу посередині: усе поруч котиться до неї. Чорна діра - це куля настільки важка, що заглибина не має дна: щойно щось перетне певну межу, навіть світло не викотиться назад. Тому її не видно напряму - чорні діри знаходять, спостерігаючи, як довкола них кружляють зорі.",
      gpt: "Коротко:\n1. Величезна зоря вигорає.\n2. Гравітація стискає її в крихітну надщільну точку.\n3. Поруч із нею тяжіння таке сильне, що світло не може втекти.\nЦя невидима зона - чорна діра. Підказати простий малюнок, щоб пояснити це на уроці?",
    } },
    { chip: "Створити", prompt: "Напиши слоган для нашого нового колд-брю.", answers: {
      gemini: "Вариться повільно. Закохує швидко.\nЩе варіант: «Холодний. М'який. Вартий чекання».",
      claude: "Якщо ваш бренд спокійний і майстерний, зробіть ставку на час: «Настоюється всю ніч. Готовий до світанку». Так 18 годин приготування стають причиною купити, і це добре виглядає на банці. Розкажіть, для кого напій, - підлаштую тон.",
      gpt: "Три напрями:\n• Майстерність: «Терпіння, налите холодним».\n• Енергія: «М'який старт без спаду».\n• Грайливо: «18 годин готуємо. 18 секунд, щоб закохатися».\nОберіть один - напишу текст для банки.",
    } },
    { chip: "Налагодити", prompt: "Чому мій список у React перерендерюється на кожне натискання клавіші?", answers: {
      gemini: "Ймовірно, стан поля вводу живе в тому ж компоненті, що й список, тож кожне натискання перерендерює обидва. Винесіть поле в окремий компонент або обгорніть список у `React.memo`.",
      claude: "Кожне натискання оновлює стан, тож React перерендерює цей компонент і всіх нащадків без мемоізації. Підступ у тому, що коли список щоразу отримує новий масив чи колбек, навіть `React.memo` його не пропустить. Спершу стабілізуйте ці пропси через `useMemo` і `useCallback`, а потім мемоізуйте список.",
      gpt: "Перевірте по черзі:\n1. Стан вище за список → винесіть поле в окремий компонент.\n2. Нові пропси щоразу → `useMemo` / `useCallback`.\n3. Нестабільні ключі → id, а не індекси.\nПеревірте в React DevTools → Profiler → «Why did this render?»",
    } },
  ],
};

const de: CompareCopy = {
  tags: { gemini: "Schnell · multimodal", claude: "Denkt gründlich · sorgfältig", gpt: "Vielseitig · strukturiert" },
  best: { gemini: "Alltag, Dateien, Audio und Video", claude: "Schwierige Probleme, Code-Reviews, lange Texte", gpt: "Code, Pläne und Schritt-für-Schritt-Arbeit" },
  thought: "3 s nachgedacht",
  perMessage: "Cr / Nachr.",
  questions: [
    { chip: "Erklären", prompt: "Erkläre einem Zehnjährigen, was ein Schwarzes Loch ist.", answers: {
      gemini: "Ein Schwarzes Loch ist ein Ort im All, an dem die Schwerkraft so stark ist, dass nichts entkommt – nicht einmal Licht. Es entsteht, wenn ein riesiger Stern in sich zusammenfällt.\nFun Fact: Würde man die Erde zu einem Schwarzen Loch pressen, wäre sie kleiner als eine Murmel.",
      claude: "Stell dir ein Trampolin mit einer Bowlingkugel in der Mitte vor: Alles in der Nähe rollt zu ihr hin. Ein Schwarzes Loch ist eine so schwere Kugel, dass die Mulde nie endet – wer eine bestimmte Grenze überschreitet, kommt nicht mehr heraus, nicht einmal Licht. Deshalb sieht man es nicht direkt; man findet es an den Sternen, die darum kreisen.",
      gpt: "Kurz gesagt:\n1. Ein riesiger Stern verbraucht seinen Brennstoff.\n2. Die Schwerkraft presst ihn zu einem winzigen, extrem dichten Punkt.\n3. In seiner Nähe ist die Anziehung so stark, dass Licht nicht entkommt.\nDiese unsichtbare Zone ist ein Schwarzes Loch. Soll ich dir eine einfache Zeichnung für den Unterricht vorschlagen?",
    } },
    { chip: "Kreativ", prompt: "Schreib einen Slogan für unseren neuen Cold Brew.", answers: {
      gemini: "Langsam gebraut. Schnell geliebt.\nAlternativ: „Kalt. Sanft. Das Warten wert.“",
      claude: "Wenn eure Marke ruhig und handwerklich wirkt, setzt auf Zeit: „Die ganze Nacht gezogen. Bereit zum Sonnenaufgang.“ So werden die 18 Stunden zum Kaufgrund, und es liest sich gut auf der Dose. Sagt mir, für wen er ist, dann passe ich den Ton an.",
      gpt: "Drei Richtungen:\n• Handwerk: „Geduld, kalt serviert.“\n• Energie: „Sanfter Start, kein Absturz.“\n• Verspielt: „18 Stunden gemacht. 18 Sekunden verliebt.“\nWählt eine, dann schreibe ich den Dosentext.",
    } },
    { chip: "Debuggen", prompt: "Warum rendert meine React-Liste bei jedem Tastendruck neu?", answers: {
      gemini: "Der State des Eingabefelds liegt wahrscheinlich in derselben Komponente wie die Liste, also rendert jeder Tastendruck beide neu. Lagere das Feld in eine eigene Komponente aus oder umhülle die Liste mit `React.memo`.",
      claude: "Jeder Tastendruck ändert den State, also rendert React diese Komponente und jedes nicht memoisierte Kind neu. Der Haken: Bekommt die Liste bei jedem Render ein neues Array oder einen neuen Callback, kann selbst `React.memo` sie nicht überspringen. Stabilisiere diese Props zuerst mit `useMemo` und `useCallback`, dann memoisiere die Liste.",
      gpt: "Prüfe der Reihe nach:\n1. State über der Liste → Eingabefeld in eigene Komponente.\n2. Neue Props bei jedem Render → `useMemo` / `useCallback`.\n3. Instabile Keys → IDs statt Indizes.\nBestätige es in den React DevTools → Profiler → „Why did this render?“",
    } },
  ],
};

const es: CompareCopy = {
  tags: { gemini: "Rápido · multimodal", claude: "Razona a fondo · cuidadoso", gpt: "Versátil · estructurado" },
  best: { gemini: "Tareas diarias, archivos, audio y vídeo", claude: "Problemas difíciles, revisión de código, textos largos", gpt: "Código, planes y trabajo paso a paso" },
  thought: "Pensó 3 s",
  perMessage: "cr / msj",
  questions: [
    { chip: "Explicar", prompt: "Explícale a un niño de diez años qué es un agujero negro.", answers: {
      gemini: "Un agujero negro es un lugar del espacio donde la gravedad es tan fuerte que nada puede salir, ni siquiera la luz. Se forma cuando una estrella gigante se colapsa.\nDato curioso: si apretaras la Tierra hasta volverla un agujero negro, sería más pequeña que una canica.",
      claude: "Imagina una cama elástica con una bola de bolos en el centro: todo lo que está cerca rueda hacia ella. Un agujero negro es una bola tan pesada que el hundimiento nunca termina: cuando algo cruza cierto borde, ni la luz puede volver a subir. Por eso no se ve directamente; los encontramos mirando cómo giran las estrellas a su alrededor.",
      gpt: "En pocas palabras:\n1. Una estrella enorme se queda sin combustible.\n2. La gravedad la aplasta en un punto diminuto y superdenso.\n3. Cerca de él, la atracción es tan fuerte que la luz no puede escapar.\nEsa zona invisible es un agujero negro. ¿Quieres un dibujo sencillo para explicarlo en clase?",
    } },
    { chip: "Crear", prompt: "Escribe un eslogan para nuestro nuevo cold brew.", answers: {
      gemini: "Preparado despacio. Amado al instante.\nOtra opción: «Frío. Suave. Vale la espera».",
      claude: "Si tu marca transmite calma y oficio, apuesta por el tiempo: «Reposado toda la noche. Listo al amanecer». Así las 18 horas de preparación se vuelven el motivo de compra, y queda bien en la lata. Cuéntame a quién va dirigido y ajusto el tono.",
      gpt: "Tres direcciones:\n• Artesanal: «Paciencia, servida en frío».\n• Energía: «Arranque suave, sin bajón».\n• Divertido: «18 horas para hacerlo. 18 segundos para enamorarte».\nElige una y redacto el texto de la lata.",
    } },
    { chip: "Depurar", prompt: "¿Por qué mi lista de React se vuelve a renderizar con cada tecla?", answers: {
      gemini: "Seguramente el estado del input vive en el mismo componente que la lista, así que cada tecla renderiza ambos. Pasa el input a su propio componente o envuelve la lista en `React.memo`.",
      claude: "Cada tecla actualiza el estado, así que React vuelve a renderizar ese componente y cada hijo sin memoizar. La trampa: si la lista recibe un array o un callback nuevo en cada render, ni `React.memo` puede saltársela. Primero estabiliza esas props con `useMemo` y `useCallback`, y después memoiza la lista.",
      gpt: "Revisa en este orden:\n1. Estado por encima de la lista → input en su propio componente.\n2. Props nuevas en cada render → `useMemo` / `useCallback`.\n3. Keys inestables → ids, no índices.\nConfírmalo en React DevTools → Profiler → «Why did this render?»",
    } },
  ],
};

const fr: CompareCopy = {
  tags: { gemini: "Rapide · multimodal", claude: "Raisonne en profondeur · soigné", gpt: "Polyvalent · structuré" },
  best: { gemini: "Tâches courantes, fichiers, audio et vidéo", claude: "Problèmes difficiles, revue de code, textes longs", gpt: "Code, plans et travail étape par étape" },
  thought: "Réfléchi 3 s",
  perMessage: "cr / msg",
  questions: [
    { chip: "Expliquer", prompt: "Explique les trous noirs à un enfant de dix ans.", answers: {
      gemini: "Un trou noir est un endroit de l'espace où la gravité est si forte que rien ne peut en sortir, pas même la lumière. Il se forme quand une étoile géante s'effondre.\nLe savais-tu ? Si on compressait la Terre en trou noir, elle serait plus petite qu'une bille.",
      claude: "Imagine un trampoline avec une boule de bowling au milieu : tout ce qui est autour roule vers elle. Un trou noir, c'est une boule si lourde que le creux ne s'arrête jamais : une fois une certaine limite franchie, même la lumière ne peut plus remonter. C'est pour ça qu'on ne le voit pas ; on le repère aux étoiles qui tournent autour.",
      gpt: "En bref :\n1. Une étoile énorme épuise son carburant.\n2. La gravité l'écrase en un point minuscule et ultra-dense.\n3. Tout près, l'attraction est si forte que la lumière ne peut pas s'échapper.\nCette zone invisible, c'est un trou noir. Tu veux un dessin simple pour l'expliquer en classe ?",
    } },
    { chip: "Créer", prompt: "Écris un slogan pour notre nouveau cold brew.", answers: {
      gemini: "Infusé lentement. Adoré aussitôt.\nAutre piste : « Froid. Doux. Ça valait l'attente. »",
      claude: "Si votre marque se veut calme et artisanale, misez sur le temps : « Infusé toute la nuit. Prêt à l'aube. » Les 18 heures de préparation deviennent la raison d'acheter, et ça se lit bien sur une canette. Dites-moi à qui il s'adresse, j'ajusterai le ton.",
      gpt: "Trois directions :\n• Artisanat : « La patience, servie froide. »\n• Énergie : « Un départ doux, sans coup de barre. »\n• Ludique : « 18 heures à préparer. 18 secondes pour l'adorer. »\nChoisissez-en une, je rédige le texte de la canette.",
    } },
    { chip: "Déboguer", prompt: "Pourquoi ma liste React se re-rend à chaque frappe ?", answers: {
      gemini: "L'état du champ est sans doute dans le même composant que la liste, donc chaque frappe re-rend les deux. Placez le champ dans son propre composant ou enveloppez la liste avec `React.memo`.",
      claude: "Chaque frappe modifie l'état, donc React re-rend ce composant et chaque enfant non mémoïsé. Le piège : si la liste reçoit un nouveau tableau ou un nouveau callback à chaque rendu, même `React.memo` ne peut pas l'ignorer. Stabilisez d'abord ces props avec `useMemo` et `useCallback`, puis mémoïsez la liste.",
      gpt: "Vérifiez dans cet ordre :\n1. État au-dessus de la liste → champ dans son propre composant.\n2. Nouvelles props à chaque rendu → `useMemo` / `useCallback`.\n3. Clés instables → des ids, pas des index.\nConfirmez dans React DevTools → Profiler → « Why did this render? »",
    } },
  ],
};

const copies: Record<string, CompareCopy> = { en, uk, de, es, fr };
export const compareCopy = (lang: string): CompareCopy => copies[lang] ?? en;

export type FreeModel = { name: string; logo: string; mono?: boolean };
const L = (file: string) => `/images/models/${file}.svg`;

/** Chat models in the picker that cost 0 credits (backend pricing.service). */
export const freeChatModels: FreeModel[] = [
  { name: "Gemini 3.8 Flash", logo: L("gemini") }, { name: "Gemini 3.5 Flash-Lite", logo: L("gemini") },
  { name: "Gemini 3.6 Flash", logo: L("gemini") }, { name: "Gemini 3.1 Flash-Lite", logo: L("gemini") },
  { name: "GPT-OSS 120B", logo: L("openai"), mono: true }, { name: "GPT-OSS 20B", logo: L("openai"), mono: true },
  { name: "Qwen 3.8", logo: L("qwen"), mono: true }, { name: "Qwen 2.5 Coder", logo: L("qwen"), mono: true },
  { name: "Llama 3.3 70B", logo: L("meta") }, { name: "Llama 4 Scout", logo: L("meta") },
  { name: "Kimi K3.1 Pro", logo: "/images/model-open.svg" }, { name: "Qwen 4 35B", logo: L("qwen"), mono: true }, { name: "GLM 5.3 Flash", logo: "/images/zai-mark.svg", mono: true },
  { name: "Mistral Small 3.1", logo: L("mistral") },
  { name: "MiniMax M3.1 Flash", logo: "/images/minimax-color.svg" }, { name: "Step 5", logo: "/images/stepfun-color.svg" },
  { name: "GLM 5.3", logo: "/images/zai-mark.svg", mono: true }, { name: "GLM 4.7 Flash", logo: "/images/zai-mark.svg", mono: true },
  { name: "Nemotron 3 Ultra", logo: L("nvidia-nemotron") }, { name: "Nemotron 3.5 Super", logo: L("nvidia-nemotron") },
  { name: "Nemotron 3.5 Lightning", logo: L("nvidia-nemotron") }, { name: "Nemotron 3 Nano Omni", logo: L("nvidia-nemotron") },
  { name: "Nemotron 3.5 Bolt", logo: L("nvidia-nemotron") }, { name: "Gemma 4 31B", logo: "/images/gemma-color.svg" },
  { name: "Gemma 4 26B", logo: "/images/gemma-color.svg" }, { name: "Gemini 3 Flash", logo: L("gemini") },
  { name: "Granite 4.0 Micro", logo: "/images/ibm-mark.svg" }, { name: "Flint 1.1", logo: "/images/model-open.svg" },
  { name: "LFM 3", logo: "/images/liquid-mark.svg" }, { name: "INTELLECT-4", logo: "/images/model-open.svg" },
  { name: "Particle-1", logo: "/images/model-open.svg" },
];

/** Image models in the picker that cost 0 credits. */
export const freeImageModels: FreeModel[] = [
  { name: "FLUX.2 Dev", logo: "/images/flux-mark.svg", mono: true }, { name: "Lucid Origin", logo: "/images/leonardo-mark.png" },
  { name: "FLUX.2 Klein 9B", logo: "/images/flux-mark.svg", mono: true }, { name: "Phoenix 1.0", logo: "/images/leonardo-mark.png" },
  { name: "FLUX.2 Klein 4B", logo: "/images/flux-mark.svg", mono: true }, { name: "FLUX.1 Schnell", logo: "/images/flux-mark.svg", mono: true },
];
