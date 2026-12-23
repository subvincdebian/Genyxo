import {
  nativePage,
  nativePageAction,
  nativePageLanguage,
  type NativePageLanguage,
} from "./native-page";

export type NativeNotice = "expired" | "incomplete" | "closed";
type Part = "history" | "profile" | "usage";

const extraAccess: Readonly<Record<string, readonly Part[]>> = {
  "approve-history": ["history"],
  "approve-profile": ["profile"],
  "approve-usage": ["profile", "usage"],
  "approve-history-profile": ["history", "profile"],
  "approve-history-usage": ["history", "profile", "usage"],
};

interface Copy {
  title: string;
  compare: string;
  scope: string;
  items: readonly string[];
  note: string;
  identity: string;
  own: string;
  allow: string;
  deny: string;
  more: string;
  extra: string;
  parts: Readonly<Record<Part, string>>;
  readOnly: string;
  history: string;
  rename: string;
  renameNote: string;
  expired: string;
  expiredText: string;
  incomplete: string;
  incompleteText: string;
  closed: string;
  closedText: string;
}

const copy: Readonly<Record<NativePageLanguage, Copy>> = {
  en: {
    title: "Sign in to Genyxo Desktop",
    compare: "Check that the app shows the same code.",
    scope: "The app will be able to",
    items: [
      "send messages, which can spend your credits",
      "read, change and delete your chats, projects, library and scheduled tasks",
      "see your profile, balance and usage, and manage plugins, their keys and skills",
    ],
    note: "It cannot see your password or payment details. Access lasts up to 30 days.",
    identity:
      "The app will only learn which account is yours. Your chats stay closed to it.",
    own: "Continue only if you started this sign-in yourself.",
    allow: "Allow",
    deny: "Cancel",
    more: "Give the app more access",
    extra: "Allow and share",
    parts: {
      history: "chat history",
      profile: "name and email",
      usage: "balance and usage",
    },
    readOnly:
      "Read only. The app cannot change your account, send messages or spend credits.",
    history: "Recent personal chats only, without projects and attachments.",
    rename: "Allow and let me change my name in the app",
    renameNote:
      "The app will see your name and email, and change your name only when you save it there. Payments, security settings and chats stay closed.",
    expired: "This link has expired",
    expiredText: "Go back to Genyxo Desktop and start signing in again.",
    incomplete: "You are not signed in yet",
    incompleteText:
      "Go back to Genyxo Desktop, start again and sign in on the website.",
    closed: "Genyxo Desktop is closed",
    closedText:
      "Open the app and press “Try again” here. If it asks you to sign in, start from the app.",
  },
  uk: {
    title: "Вхід у Genyxo Desktop",
    compare: "Перевірте, що в застосунку той самий код.",
    scope: "Застосунок зможе",
    items: [
      "надсилати повідомлення, зокрема за ваші кредити",
      "читати, змінювати й видаляти чати, проєкти, бібліотеку та заплановані завдання",
      "бачити профіль, баланс і витрати, вмикати й вимикати плагіни",
    ],
    note: "Пароль і платіжні дані застосунку недоступні. Доступ діє до 30 днів.",
    identity:
      "Застосунок дізнається лише, який акаунт ваш. Чати залишаться для нього закритими.",
    own: "Продовжуйте, лише якщо вхід почали ви.",
    allow: "Дозволити",
    deny: "Скасувати",
    more: "Дати застосунку більше доступу",
    extra: "Дозволити й відкрити",
    parts: {
      history: "історію чатів",
      profile: "ім’я та пошту",
      usage: "баланс і витрати",
    },
    readOnly:
      "Лише читання. Застосунок не зможе змінювати акаунт, надсилати повідомлення чи витрачати кредити.",
    history: "Тільки недавні особисті чати, без проєктів і вкладень.",
    rename: "Дозволити й змінювати ім’я в застосунку",
    renameNote:
      "Застосунок побачить ім’я та пошту й змінить ім’я, лише коли ви збережете його там. Платежі, безпека й чати залишаться закритими.",
    expired: "Посилання застаріло",
    expiredText: "Поверніться в Genyxo Desktop і почніть вхід ще раз.",
    incomplete: "Ви ще не увійшли",
    incompleteText:
      "Поверніться в Genyxo Desktop, почніть ще раз і увійдіть на сайті.",
    closed: "Genyxo Desktop закрито",
    closedText:
      "Відкрийте застосунок і натисніть «Повторити». Якщо він просить увійти, почніть вхід із нього.",
  },
  de: {
    title: "Bei Genyxo Desktop anmelden",
    compare: "Prüfe, ob die App denselben Code zeigt.",
    scope: "Die App kann dann",
    items: [
      "Nachrichten senden, auch auf Kosten deiner Credits",
      "Chats, Projekte, Bibliothek und geplante Aufgaben lesen, ändern und löschen",
      "Profil, Guthaben und Verbrauch sehen sowie Plugins, ihre Schlüssel und Skills verwalten",
    ],
    note: "Passwort und Zahlungsdaten bleiben verborgen. Der Zugriff gilt bis zu 30 Tage.",
    identity:
      "Die App erfährt nur, welches Konto deins ist. Deine Chats bleiben für sie verschlossen.",
    own: "Fahre nur fort, wenn du die Anmeldung selbst gestartet hast.",
    allow: "Erlauben",
    deny: "Abbrechen",
    more: "Der App mehr Zugriff geben",
    extra: "Erlauben und freigeben",
    parts: {
      history: "Chatverlauf",
      profile: "Name und E-Mail",
      usage: "Guthaben und Verbrauch",
    },
    readOnly:
      "Nur Lesen. Die App kann weder dein Konto ändern noch Nachrichten senden oder Credits ausgeben.",
    history: "Nur neuere persönliche Chats, ohne Projekte und Anhänge.",
    rename: "Erlauben und Namen in der App ändern",
    renameNote:
      "Die App sieht Name und E-Mail und ändert den Namen nur, wenn du ihn dort speicherst. Zahlungen, Sicherheit und Chats bleiben verschlossen.",
    expired: "Dieser Link ist abgelaufen",
    expiredText:
      "Geh zurück zu Genyxo Desktop und starte die Anmeldung erneut.",
    incomplete: "Du bist noch nicht angemeldet",
    incompleteText:
      "Geh zurück zu Genyxo Desktop, starte erneut und melde dich auf der Website an.",
    closed: "Genyxo Desktop ist geschlossen",
    closedText:
      "Öffne die App und klicke hier auf „Erneut versuchen“. Fragt sie nach der Anmeldung, starte dort.",
  },
  es: {
    title: "Iniciar sesión en Genyxo Desktop",
    compare: "Comprueba que la aplicación muestra el mismo código.",
    scope: "La aplicación podrá",
    items: [
      "enviar mensajes, lo que puede gastar tus créditos",
      "leer, cambiar y eliminar chats, proyectos, biblioteca y tareas programadas",
      "ver tu perfil, saldo y uso, y gestionar plugins, sus claves y habilidades",
    ],
    note: "No puede ver tu contraseña ni tus datos de pago. El acceso dura hasta 30 días.",
    identity:
      "La aplicación solo sabrá cuál es tu cuenta. No tendrá acceso a tus chats.",
    own: "Continúa solo si has iniciado tú este acceso.",
    allow: "Permitir",
    deny: "Cancelar",
    more: "Dar más acceso a la aplicación",
    extra: "Permitir y compartir",
    parts: {
      history: "historial de chats",
      profile: "nombre y correo",
      usage: "saldo y uso",
    },
    readOnly:
      "Solo lectura. La aplicación no puede cambiar tu cuenta, enviar mensajes ni gastar créditos.",
    history: "Solo chats personales recientes, sin proyectos ni adjuntos.",
    rename: "Permitir y cambiar mi nombre en la aplicación",
    renameNote:
      "La aplicación verá tu nombre y correo, y cambiará el nombre solo cuando lo guardes allí. Pagos, seguridad y chats seguirán cerrados.",
    expired: "Este enlace ha caducado",
    expiredText: "Vuelve a Genyxo Desktop e inicia sesión de nuevo.",
    incomplete: "Aún no has iniciado sesión",
    incompleteText:
      "Vuelve a Genyxo Desktop, empieza de nuevo e inicia sesión en el sitio web.",
    closed: "Genyxo Desktop está cerrado",
    closedText:
      "Abre la aplicación y pulsa «Reintentar» aquí. Si te pide iniciar sesión, empieza desde ella.",
  },
  fr: {
    title: "Connexion à Genyxo Desktop",
    compare: "Vérifiez que l’application affiche le même code.",
    scope: "L’application pourra",
    items: [
      "envoyer des messages, ce qui peut utiliser vos crédits",
      "lire, modifier et supprimer vos chats, projets, bibliothèque et tâches planifiées",
      "voir votre profil, solde et consommation, et gérer les plugins, leurs clés et les compétences",
    ],
    note: "Elle ne voit ni votre mot de passe ni vos données de paiement. L’accès dure jusqu’à 30 jours.",
    identity:
      "L’application saura seulement quel compte est le vôtre. Vos chats lui restent fermés.",
    own: "Continuez uniquement si vous avez lancé cette connexion.",
    allow: "Autoriser",
    deny: "Annuler",
    more: "Donner plus d’accès à l’application",
    extra: "Autoriser et partager",
    parts: {
      history: "historique des chats",
      profile: "nom et e-mail",
      usage: "solde et consommation",
    },
    readOnly:
      "Lecture seule. L’application ne peut ni modifier votre compte, ni envoyer de messages, ni utiliser vos crédits.",
    history:
      "Chats personnels récents uniquement, sans projets ni pièces jointes.",
    rename: "Autoriser et modifier mon nom dans l’application",
    renameNote:
      "L’application verra votre nom et votre e-mail, et ne modifiera le nom que lorsque vous l’y enregistrez. Paiements, sécurité et chats restent fermés.",
    expired: "Ce lien a expiré",
    expiredText: "Revenez dans Genyxo Desktop et relancez la connexion.",
    incomplete: "Vous n’êtes pas encore connecté",
    incompleteText:
      "Revenez dans Genyxo Desktop, recommencez et connectez-vous sur le site.",
    closed: "Genyxo Desktop est fermé",
    closedText:
      "Ouvrez l’application, puis appuyez ici sur « Réessayer ». Si elle demande une connexion, recommencez depuis elle.",
  },
  ru: {
    title: "Вход в Genyxo Desktop",
    compare: "Проверьте, что в приложении тот же код.",
    scope: "Приложение сможет",
    items: [
      "отправлять сообщения, в том числе за ваши кредиты",
      "читать, менять и удалять чаты, проекты, библиотеку и запланированные задачи",
      "видеть профиль, баланс и расход, управлять плагинами, их ключами и навыками",
    ],
    note: "Пароль и платёжные данные приложению недоступны. Доступ действует до 30 дней.",
    identity:
      "Приложение узнает только, какой аккаунт ваш. Чаты останутся для него закрыты.",
    own: "Продолжайте, только если вход начали вы.",
    allow: "Разрешить",
    deny: "Отмена",
    more: "Дать приложению больше доступа",
    extra: "Разрешить и открыть",
    parts: {
      history: "историю чатов",
      profile: "имя и почту",
      usage: "баланс и расход",
    },
    readOnly:
      "Только чтение. Приложение не сможет менять аккаунт, отправлять сообщения и тратить кредиты.",
    history: "Только недавние личные чаты, без проектов и вложений.",
    rename: "Разрешить и менять имя в приложении",
    renameNote:
      "Приложение увидит имя и почту и изменит имя, только когда вы сохраните его там. Платежи, безопасность и чаты останутся закрыты.",
    expired: "Ссылка устарела",
    expiredText: "Вернитесь в Genyxo Desktop и начните вход ещё раз.",
    incomplete: "Вы ещё не вошли",
    incompleteText:
      "Вернитесь в Genyxo Desktop, начните ещё раз и войдите на сайте.",
    closed: "Genyxo Desktop закрыт",
    closedText:
      "Откройте приложение и нажмите «Повторить». Если оно просит войти, начните вход из него.",
  },
};

interface Form {
  decision: string;
  csrf: string;
}

function form(
  action: string,
  { decision, csrf }: Form,
  label: string,
  className = "",
) {
  return (
    `<form method="post" action="${action}" data-decision="${decision}"><input type="hidden" name="csrf" value="${csrf}">` +
    `<button${className} name="decision" value="${decision}">${label}</button></form>`
  );
}

export function nativeConsentPage(input: {
  action: string;
  verification: string;
  approve: Form;
  deny: Form;
  extra: readonly Form[];
  language: string | undefined;
}) {
  const lang = nativePageLanguage(input.language);
  const t = copy[lang];
  const full = input.approve.decision === "approve-workspace";
  const extra = input.extra
    .map((item) => {
      const parts = extraAccess[item.decision];
      const note = parts
        ? (parts.includes("history") ? t.history + " " : "") + t.readOnly
        : t.renameNote;
      const label = parts
        ? `${t.extra}: ${parts.map((part) => t.parts[part]).join(", ")}`
        : t.rename;
      return form(input.action, item, label).replace(
        "<button",
        `<p>${note}</p><button`,
      );
    })
    .join("");
  return nativePage(
    lang,
    t.title,
    `<p>${t.compare}</p><div class="code" role="text" aria-label="${input.verification}"><span>${input.verification.slice(0, 4)}</span><span>${input.verification.slice(4)}</span></div>` +
      (full
        ? `<p class="scope">${t.scope}</p><ul>${t.items.map((item) => `<li>${item}</li>`).join("")}</ul><p class="note">${t.note} ${t.own}</p>`
        : `<p>${t.identity} ${t.own}</p>`) +
      `<div class="actions">${form(input.action, input.deny, t.deny)}${form(input.action, input.approve, t.allow, ' class="primary"')}</div>` +
      (extra ? `<details><summary>${t.more}</summary>${extra}</details>` : ""),
  );
}

export function nativeNoticePage(
  notice: NativeNotice,
  retry: string,
  language: string | undefined,
) {
  const lang = nativePageLanguage(language);
  const t = copy[lang];
  return nativePage(
    lang,
    t[notice],
    `<p>${t[`${notice}Text`]}</p>` +
      nativePageAction(lang, notice === "expired" ? null : retry),
  );
}
