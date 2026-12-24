import type { Repeat } from "@/features/workspace";
import type { Language } from "@/shared/i18n";

export type RecipeText = { title: string; hint: string; prompt: string };
export type Recipe = { id: string; icon: string; repeat: Repeat; time: string; weekday?: number; location?: boolean; text: Partial<Record<Language, RecipeText>> & { en: RecipeText } };

export const RECIPES: readonly Recipe[] = [
  { id: "morning", icon: "M10 3v1.5M4.3 5.3l1 1M15.7 5.3l-1 1M3 11h1.5M15.5 11H17M6.5 11a3.5 3.5 0 0 1 7 0M3 15h14", repeat: "weekdays", time: "08:00", location: true, text: {
    en: { title: "Morning briefing", hint: "Weather, the drive to work and local news every morning", prompt: "Give me a short morning briefing for my area: today's weather, the usual travel time to @Work if I saved it, and the 3 most important local news with sources. Keep it brief and friendly." },
    uk: { title: "Ранковий огляд", hint: "Погода, дорога на роботу й місцеві новини щоранку", prompt: "Зроби короткий ранковий огляд для мого району: погода на сьогодні, звичний час дороги до @Work, якщо я його зберіг, і 3 найважливіші місцеві новини з джерелами. Коротко й дружньо." },
    es: { title: "Resumen matutino", hint: "Tiempo, trayecto al trabajo y noticias locales cada mañana", prompt: "Hazme un breve resumen matutino de mi zona: el tiempo de hoy, el trayecto habitual a @Work si lo guardé y las 3 noticias locales más importantes con fuentes. Breve y cercano." },
    de: { title: "Morgenüberblick", hint: "Wetter, Arbeitsweg und lokale Nachrichten jeden Morgen", prompt: "Gib mir einen kurzen Morgenüberblick für meine Gegend: das heutige Wetter, die übliche Fahrzeit zu @Work, falls gespeichert, und die 3 wichtigsten lokalen Nachrichten mit Quellen. Kurz und freundlich." },
    fr: { title: "Briefing du matin", hint: "Météo, trajet et actualités locales chaque matin", prompt: "Fais-moi un court briefing du matin pour mon secteur : la météo du jour, le temps de trajet habituel vers @Work si je l’ai enregistré et les 3 actualités locales les plus importantes avec leurs sources. Bref et chaleureux." },
  } },
  { id: "news", icon: "M4 4.5h9.5v11H5.5A1.5 1.5 0 0 1 4 14V4.5ZM13.5 7.5H16V14a1.5 1.5 0 0 1-1.5 1.5M6.5 7.5h4.5M6.5 10h4.5M6.5 12.5h3", repeat: "daily", time: "19:00", text: {
    en: { title: "Evening news digest", hint: "The day's top headlines with sources", prompt: "Search the web and give me the 5 most important news stories of the day, one or two sentences each, with sources." },
    uk: { title: "Вечірній дайджест новин", hint: "Головні події дня з джерелами", prompt: "Знайди в інтернеті 5 найважливіших новин дня. По одному-два речення на кожну, з джерелами." },
    es: { title: "Noticias de la tarde", hint: "Los titulares del día con fuentes", prompt: "Busca en la web las 5 noticias más importantes del día, una o dos frases cada una, con fuentes." },
    de: { title: "Nachrichten am Abend", hint: "Die wichtigsten Schlagzeilen des Tages mit Quellen", prompt: "Suche im Web die 5 wichtigsten Nachrichten des Tages, je ein bis zwei Sätze, mit Quellen." },
    fr: { title: "L’actualité du soir", hint: "Les grands titres du jour avec leurs sources", prompt: "Cherche sur le web les 5 actualités les plus importantes du jour, une ou deux phrases chacune, avec leurs sources." },
  } },
  { id: "weekend", icon: "M5 3.5v2M15 3.5v2M3.5 7.5h13M4.5 5h11a1 1 0 0 1 1 1v9.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM7 11h2M11 11h2M7 14h2", repeat: "weekly", weekday: 5, time: "17:00", location: true, text: {
    en: { title: "Weekend ideas", hint: "Events and places near you every Friday", prompt: "Suggest 5 ideas for this weekend near me: events, places to visit and somewhere good to eat, with the weather forecast and sources." },
    uk: { title: "Ідеї на вихідні", hint: "Події та місця поруч щоп’ятниці", prompt: "Запропонуй 5 ідей на ці вихідні поруч зі мною: події, місця для прогулянки й де смачно поїсти. Додай прогноз погоди та джерела." },
    es: { title: "Ideas para el fin de semana", hint: "Eventos y lugares cercanos cada viernes", prompt: "Propón 5 ideas para este fin de semana cerca de mí: eventos, lugares que visitar y dónde comer bien, con el pronóstico del tiempo y fuentes." },
    de: { title: "Ideen fürs Wochenende", hint: "Jeden Freitag Events und Orte in deiner Nähe", prompt: "Schlage 5 Ideen für dieses Wochenende in meiner Nähe vor: Events, Ausflugsziele und gutes Essen, mit Wettervorhersage und Quellen." },
    fr: { title: "Idées pour le week-end", hint: "Sorties et lieux près de vous chaque vendredi", prompt: "Propose 5 idées pour ce week-end près de chez moi : événements, lieux à visiter et bonnes adresses où manger, avec la météo et les sources." },
  } },
  { id: "tech", icon: "M7 3.5h6M10 3.5V6M5.5 6h9a1 1 0 0 1 1 1v7.5a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1ZM8 10h.01M12 10h.01M8 13h4", repeat: "weekly", weekday: 1, time: "09:00", text: {
    en: { title: "Weekly AI roundup", hint: "What happened in AI and tech this week", prompt: "Search the web and summarise the most important AI and tech news of the past week: models, products and research, with sources." },
    uk: { title: "Огляд ШІ за тиждень", hint: "Що сталося у світі ШІ й технологій", prompt: "Знайди в інтернеті й коротко виклади головні новини ШІ та технологій за минулий тиждень: моделі, продукти, дослідження. З джерелами." },
    es: { title: "IA de la semana", hint: "Lo que pasó en IA y tecnología", prompt: "Busca en la web y resume las noticias más importantes de IA y tecnología de la semana pasada: modelos, productos e investigación, con fuentes." },
    de: { title: "KI-Wochenrückblick", hint: "Was diese Woche in KI und Technik geschah", prompt: "Suche im Web und fasse die wichtigsten KI- und Technik-Nachrichten der letzten Woche zusammen: Modelle, Produkte und Forschung, mit Quellen." },
    fr: { title: "L’IA de la semaine", hint: "Ce qui s’est passé dans l’IA et la tech", prompt: "Cherche sur le web et résume l’actualité IA et tech la plus importante de la semaine passée : modèles, produits et recherche, avec leurs sources." },
  } },
];
