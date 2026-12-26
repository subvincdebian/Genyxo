import type { Language } from "@/shared/i18n";
import type { DictationFailure } from "./dictation";

const order: readonly Language[] = ["en", "uk", "es", "de", "fr"];
const rows = {
  dictate: ["Dictate", "Диктувати", "Dictar", "Diktieren", "Dicter"],
  dictation: ["Dictation", "Диктування", "Dictado", "Diktat", "Dictée"],
  cancel: ["Cancel dictation (Esc)", "Скасувати диктування (Esc)", "Cancelar dictado (Esc)", "Diktat abbrechen (Esc)", "Annuler la dictée (Échap)"],
  finish: ["Finish dictation (Enter)", "Завершити диктування (Enter)", "Terminar dictado (Enter)", "Diktat beenden (Enter)", "Terminer la dictée (Entrée)"],
  choose: ["Choose microphone", "Вибрати мікрофон", "Elegir micrófono", "Mikrofon wählen", "Choisir le micro"],
  starting: ["Turning on the microphone", "Вмикаю мікрофон", "Activando el micrófono", "Mikrofon wird eingeschaltet", "Activation du micro"],
  transcribing: ["Turning speech into text", "Перетворюю мовлення на текст", "Convirtiendo la voz en texto", "Sprache wird zu Text", "Conversion de la voix en texte"],
  quiet: ["The microphone is silent. Choose another one or check that it is not muted.", "Мікрофон мовчить. Виберіть інший або перевірте, чи його не вимкнено.", "El micrófono no capta sonido. Elige otro o comprueba que no esté silenciado.", "Das Mikrofon ist stumm. Wähle ein anderes oder prüfe, ob es stummgeschaltet ist.", "Le micro est silencieux. Choisissez-en un autre ou vérifiez qu’il n’est pas coupé."],
  unsupported: ["Dictation is not supported in this browser.", "Цей браузер не підтримує диктування.", "Este navegador no admite el dictado.", "Dieser Browser unterstützt kein Diktat.", "Ce navigateur ne prend pas en charge la dictée."],
  denied: ["Microphone access is off. Allow it in the browser’s site settings.", "Немає доступу до мікрофона. Дозвольте його в налаштуваннях сайту в браузері.", "El acceso al micrófono está desactivado. Permítelo en los ajustes del sitio.", "Der Mikrofonzugriff ist aus. Erlaube ihn in den Website-Einstellungen.", "L’accès au micro est désactivé. Autorisez-le dans les réglages du site."],
  "no-microphone": ["No microphone found.", "Мікрофон не знайдено.", "No se encontró ningún micrófono.", "Kein Mikrofon gefunden.", "Aucun micro trouvé."],
  "in-use": ["The microphone did not start. Another app may be using it.", "Мікрофон не ввімкнувся. Можливо, його використовує інша програма.", "El micrófono no se activó. Quizá lo esté usando otra aplicación.", "Das Mikrofon startet nicht. Vielleicht nutzt es eine andere App.", "Le micro n’a pas démarré. Une autre application l’utilise peut-être."],
  silent: ["The microphone recorded silence. Choose another one or check that it is not muted.", "Мікрофон записав тишу. Виберіть інший або перевірте, чи його не вимкнено.", "El micrófono grabó silencio. Elige otro o comprueba que no esté silenciado.", "Das Mikrofon hat nur Stille aufgenommen. Wähle ein anderes oder prüfe die Stummschaltung.", "Le micro n’a enregistré que du silence. Choisissez-en un autre ou vérifiez qu’il n’est pas coupé."],
  empty: ["No speech was recognized. Try again closer to the microphone.", "Мовлення не розпізнано. Спробуйте ще раз ближче до мікрофона.", "No se reconoció la voz. Inténtalo más cerca del micrófono.", "Keine Sprache erkannt. Versuche es näher am Mikrofon.", "Aucune parole reconnue. Réessayez plus près du micro."],
  "signed-out": ["Sign in to use dictation.", "Увійдіть, щоб диктувати.", "Inicia sesión para dictar.", "Melde dich an, um zu diktieren.", "Connectez-vous pour dicter."],
  busy: ["The voice service is busy. Try again in a minute.", "Сервіс розпізнавання зайнятий. Спробуйте за хвилину.", "El servicio de voz está ocupado. Inténtalo en un minuto.", "Der Sprachdienst ist ausgelastet. Versuche es in einer Minute.", "Le service vocal est occupé. Réessayez dans une minute."],
  failed: ["Speech could not be recognized. Try again.", "Не вдалося розпізнати мовлення. Спробуйте ще раз.", "No se pudo reconocer la voz. Inténtalo de nuevo.", "Die Sprache konnte nicht erkannt werden. Versuche es erneut.", "La parole n’a pas pu être reconnue. Réessayez."],
} satisfies Record<DictationFailure | "dictate" | "dictation" | "cancel" | "finish" | "choose" | "starting" | "transcribing" | "quiet", readonly [string, string, string, string, string]>;

export const dictationCopy = (key: keyof typeof rows, language: Language) => rows[key][Math.max(0, order.indexOf(language))];
