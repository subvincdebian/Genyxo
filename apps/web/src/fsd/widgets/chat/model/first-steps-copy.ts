import type { Language } from "@/shared/i18n";

export const topics = ["writing", "work", "code", "study", "images"] as const;
export type Topic = (typeof topics)[number];
type Copy = Readonly<
  Record<
    | "title1"
    | "title2"
    | "title3"
    | "close"
    | "skip"
    | "done"
    | "step"
    | "examplesTitle"
    | "hideExamples"
    | "short"
    | "full"
    | "about"
    | "aboutHint"
    | "useFor"
    | "answerShort"
    | "answerFull"
    | "aboutLine"
    | "note"
    | "failed",
    string
  > & {
    topics: Readonly<Record<Topic, string>>;
    examples: Readonly<Record<Topic, readonly string[]>>;
  }
>;

export const firstStepsCopy: Readonly<Record<Language, Copy>> = {
  en: {
    title1: "What do you need most often?",
    title2: "How should I answer?",
    title3: "What should I know about you?",
    close: "Skip all questions",
    skip: "Skip",
    done: "Done",
    step: "{n} of 3",
    examplesTitle: "Try one of these",
    hideExamples: "Hide the examples",
    short: "Briefly",
    full: "In detail",
    about: "About you",
    aboutHint: "For example: I teach maths at a school",
    useFor: "I mostly use Genyxo for: {topic}.",
    answerShort: "Answer briefly and to the point.",
    answerFull: "Answer in detail, with explanations and examples.",
    aboutLine: "About me: {text}",
    note: "Your answers become instructions for Genyxo. You can change them in your account settings.",
    failed: "Your answers were not saved. You can add them in your account settings.",
    topics: {
      writing: "Writing",
      work: "Tables and slides",
      code: "Code",
      study: "Studying",
      images: "Images"
    },
    examples: {
      writing: [
        "Write a polite email asking to move our meeting to Friday",
        "Rewrite my text so it is simpler and shorter",
        "Turn my notes into a clear article outline"
      ],
      work: [
        "Make a monthly expense table with totals and a chart",
        "Make a six-slide presentation about my product",
        "Compare two offers and say which one is better value"
      ],
      code: [
        "Make a simple page with a sign-up form",
        "Explain what my code does and find mistakes in it",
        "Write a script that renames photos by the date they were taken"
      ],
      study: [
        "Explain the theory of relativity in simple words",
        "Make a two-week exam study plan",
        "Test me: ask five questions about European history"
      ],
      images: [
        "Draw a minimalist logo for a coffee shop",
        "Make a cover for a post about a trip to the mountains",
        "Suggest five ideas for decorating a child's room"
      ]
    }
  },
  uk: {
    title1: "Що вам потрібно найчастіше?",
    title2: "Як вам відповідати?",
    title3: "Що мені варто знати про вас?",
    close: "Пропустити всі запитання",
    skip: "Пропустити",
    done: "Готово",
    step: "{n} із 3",
    examplesTitle: "Спробуйте почати з цього",
    hideExamples: "Сховати приклади",
    short: "Коротко",
    full: "Докладно",
    about: "Про вас",
    aboutHint: "Наприклад: викладаю математику в школі",
    useFor: "Найчастіше мені потрібні: {topic}.",
    answerShort: "Відповідай коротко й по суті.",
    answerFull: "Відповідай докладно, з поясненнями та прикладами.",
    aboutLine: "Про мене: {text}",
    note: "Відповіді стануть інструкціями для Genyxo. Змінити їх можна в налаштуваннях акаунта.",
    failed: "Відповіді не збереглися. Їх можна додати в налаштуваннях акаунта.",
    topics: {
      writing: "Тексти",
      work: "Таблиці та презентації",
      code: "Code",
      study: "Навчання",
      images: "Зображення"
    },
    examples: {
      writing: [
        "Напиши ввічливий лист із проханням перенести зустріч на п'ятницю",
        "Перепиши мій текст простіше й коротше",
        "Зроби з моїх нотаток зрозумілий план статті"
      ],
      work: [
        "Склади таблицю витрат за місяць із підсумками та графіком",
        "Зроби презентацію про мій продукт на шість слайдів",
        "Порівняй дві пропозиції та скажи, яка вигідніша"
      ],
      code: [
        "Зроби просту сторінку з формою запису",
        "Поясни, що робить мій код, і знайди в ньому помилки",
        "Напиши скрипт, який перейменує фото за датою зйомки"
      ],
      study: [
        "Поясни теорію відносності простими словами",
        "Склади план підготовки до іспиту на два тижні",
        "Перевір мене: постав п'ять запитань з історії Європи"
      ],
      images: [
        "Намалюй мінімалістичний логотип для кав'ярні",
        "Зроби обкладинку для допису про поїздку в гори",
        "Запропонуй п'ять ідей для оформлення дитячої"
      ]
    }
  },
  es: {
    title1: "¿Qué necesitas más a menudo?",
    title2: "¿Cómo debo responder?",
    title3: "¿Qué debo saber de ti?",
    close: "Omitir todas las preguntas",
    skip: "Omitir",
    done: "Listo",
    step: "{n} de 3",
    examplesTitle: "Prueba con algo de esto",
    hideExamples: "Ocultar los ejemplos",
    short: "Breve",
    full: "Con detalle",
    about: "Sobre ti",
    aboutHint: "Por ejemplo: enseño matemáticas en un colegio",
    useFor: "Uso Genyxo sobre todo para: {topic}.",
    answerShort: "Responde de forma breve y al grano.",
    answerFull: "Responde con detalle, con explicaciones y ejemplos.",
    aboutLine: "Sobre mí: {text}",
    note: "Tus respuestas serán instrucciones para Genyxo. Puedes cambiarlas en los ajustes de la cuenta.",
    failed: "No se guardaron tus respuestas. Puedes añadirlas en los ajustes de la cuenta.",
    topics: {
      writing: "Textos",
      work: "Tablas y presentaciones",
      code: "Code",
      study: "Estudio",
      images: "Imágenes"
    },
    examples: {
      writing: [
        "Escribe un correo amable para pasar la reunión al viernes",
        "Reescribe mi texto más simple y corto",
        "Convierte mis notas en un esquema claro de artículo"
      ],
      work: [
        "Haz una tabla de gastos del mes con totales y un gráfico",
        "Haz una presentación de seis diapositivas sobre mi producto",
        "Compara dos ofertas y dime cuál conviene más"
      ],
      code: [
        "Haz una página sencilla con un formulario de inscripción",
        "Explica qué hace mi código y encuentra errores",
        "Escribe un script que renombre fotos según su fecha"
      ],
      study: [
        "Explica la teoría de la relatividad con palabras sencillas",
        "Haz un plan de estudio de dos semanas para un examen",
        "Ponme a prueba: haz cinco preguntas sobre historia de Europa"
      ],
      images: [
        "Dibuja un logotipo minimalista para una cafetería",
        "Haz una portada para una publicación sobre un viaje a la montaña",
        "Propón cinco ideas para decorar una habitación infantil"
      ]
    }
  },
  de: {
    title1: "Was brauchen Sie am häufigsten?",
    title2: "Wie soll ich antworten?",
    title3: "Was sollte ich über Sie wissen?",
    close: "Alle Fragen überspringen",
    skip: "Überspringen",
    done: "Fertig",
    step: "{n} von 3",
    examplesTitle: "Beginnen Sie zum Beispiel hiermit",
    hideExamples: "Beispiele ausblenden",
    short: "Kurz",
    full: "Ausführlich",
    about: "Über Sie",
    aboutHint: "Zum Beispiel: Ich unterrichte Mathematik an einer Schule",
    useFor: "Ich nutze Genyxo vor allem für: {topic}.",
    answerShort: "Antworte kurz und auf den Punkt.",
    answerFull: "Antworte ausführlich, mit Erklärungen und Beispielen.",
    aboutLine: "Über mich: {text}",
    note: "Ihre Antworten werden zu Anweisungen für Genyxo. Ändern können Sie sie in den Kontoeinstellungen.",
    failed: "Ihre Antworten wurden nicht gespeichert. Sie können sie in den Kontoeinstellungen ergänzen.",
    topics: {
      writing: "Texte",
      work: "Tabellen und Präsentationen",
      code: "Code",
      study: "Lernen",
      images: "Bilder"
    },
    examples: {
      writing: [
        "Schreibe eine höfliche E-Mail mit der Bitte, unser Treffen auf Freitag zu verschieben",
        "Schreibe meinen Text einfacher und kürzer",
        "Mache aus meinen Notizen eine klare Artikelgliederung"
      ],
      work: [
        "Erstelle eine Monatstabelle der Ausgaben mit Summen und Diagramm",
        "Erstelle eine Präsentation mit sechs Folien über mein Produkt",
        "Vergleiche zwei Angebote und sage, welches günstiger ist"
      ],
      code: [
        "Erstelle eine einfache Seite mit Anmeldeformular",
        "Erkläre, was mein Code macht, und finde Fehler darin",
        "Schreibe ein Skript, das Fotos nach Aufnahmedatum umbenennt"
      ],
      study: [
        "Erkläre die Relativitätstheorie in einfachen Worten",
        "Erstelle einen zweiwöchigen Lernplan für eine Prüfung",
        "Teste mich: Stelle fünf Fragen zur europäischen Geschichte"
      ],
      images: [
        "Zeichne ein minimalistisches Logo für ein Café",
        "Erstelle ein Titelbild für einen Beitrag über eine Reise in die Berge",
        "Schlage fünf Ideen für ein Kinderzimmer vor"
      ]
    }
  },
  fr: {
    title1: "De quoi avez-vous le plus souvent besoin ?",
    title2: "Comment dois-je répondre ?",
    title3: "Que dois-je savoir sur vous ?",
    close: "Passer toutes les questions",
    skip: "Passer",
    done: "Terminé",
    step: "{n} sur 3",
    examplesTitle: "Essayez l'une de ces idées",
    hideExamples: "Masquer les exemples",
    short: "Brièvement",
    full: "En détail",
    about: "À propos de vous",
    aboutHint: "Par exemple : j'enseigne les maths dans une école",
    useFor: "J'utilise surtout Genyxo pour : {topic}.",
    answerShort: "Réponds brièvement et va à l'essentiel.",
    answerFull: "Réponds en détail, avec des explications et des exemples.",
    aboutLine: "À propos de moi : {text}",
    note: "Vos réponses deviennent des instructions pour Genyxo. Modifiez-les dans les réglages du compte.",
    failed: "Vos réponses n'ont pas été enregistrées. Ajoutez-les dans les réglages du compte.",
    topics: {
      writing: "Textes",
      work: "Tableaux et présentations",
      code: "Code",
      study: "Études",
      images: "Images"
    },
    examples: {
      writing: [
        "Écris un e-mail poli pour reporter notre réunion à vendredi",
        "Réécris mon texte plus simplement et plus court",
        "Transforme mes notes en plan d'article clair"
      ],
      work: [
        "Fais un tableau des dépenses du mois avec totaux et graphique",
        "Fais une présentation de six diapositives sur mon produit",
        "Compare deux offres et dis laquelle est la plus avantageuse"
      ],
      code: [
        "Fais une page simple avec un formulaire d'inscription",
        "Explique ce que fait mon code et trouve les erreurs",
        "Écris un script qui renomme les photos selon leur date"
      ],
      study: [
        "Explique la théorie de la relativité avec des mots simples",
        "Fais un plan de révision de deux semaines pour un examen",
        "Teste-moi : pose cinq questions sur l'histoire de l'Europe"
      ],
      images: [
        "Dessine un logo minimaliste pour un café",
        "Fais une couverture pour une publication sur un voyage à la montagne",
        "Propose cinq idées pour décorer une chambre d'enfant"
      ]
    }
  }
};
