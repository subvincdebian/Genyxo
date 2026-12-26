import type { Language } from "@/shared/i18n";

const rows = `
connecting|Connecting to the computer…|З’єднуємося з комп’ютером…|Conectando con el ordenador…|Verbindung zum Computer…|Connexion à l’ordinateur…
signInTitle|Sign in to continue|Увійдіть, щоб продовжити|Inicia sesión para continuar|Melde dich an, um fortzufahren|Connectez-vous pour continuer
signInText|Use the same Genyxo account as on the computer.|Використайте той самий акаунт Genyxo, що й на комп’ютері.|Usa la misma cuenta de Genyxo que en el ordenador.|Nutze dasselbe Genyxo-Konto wie auf dem Computer.|Utilisez le même compte Genyxo que sur l’ordinateur.
signIn|Sign in|Увійти|Iniciar sesión|Anmelden|Se connecter
endedTitle|This connection has ended|З’єднання завершено|La conexión ha terminado|Diese Verbindung ist beendet|Cette connexion est terminée
endedText|Open the chat in Genyxo on the computer, choose “Phone control” and scan a new code.|Відкрийте чат у Genyxo на комп’ютері, виберіть «Керування з телефона» і відскануйте новий код.|Abre el chat en Genyxo en el ordenador, elige «Control desde el teléfono» y escanea un código nuevo.|Öffne den Chat in Genyxo auf dem Computer, wähle „Steuerung per Telefon“ und scanne einen neuen Code.|Ouvrez le chat dans Genyxo sur l’ordinateur, choisissez « Contrôle depuis le téléphone » et scannez un nouveau code.
failed|Could not connect. Check the internet.|Не вдалося з’єднатися. Перевірте інтернет.|No se pudo conectar. Revisa internet.|Verbindung fehlgeschlagen. Prüfe das Internet.|Connexion impossible. Vérifiez Internet.
retry|Try again|Спробувати ще раз|Reintentar|Erneut versuchen|Réessayer
online|Computer online|Комп’ютер на зв’язку|Ordenador en línea|Computer online|Ordinateur en ligne
offline|Computer offline|Комп’ютер не на зв’язку|Ordenador sin conexión|Computer offline|Ordinateur hors ligne
offlineText|Turn on the computer and open Genyxo. The chat will return by itself.|Увімкніть комп’ютер і відкрийте Genyxo. Чат повернеться сам.|Enciende el ordenador y abre Genyxo. El chat volverá solo.|Schalte den Computer ein und öffne Genyxo. Der Chat kommt von selbst zurück.|Allumez l’ordinateur et ouvrez Genyxo. Le chat reviendra tout seul.
working|Working…|Працює…|Trabajando…|Arbeitet…|En cours…
waiting|Waiting for your decision|Чекає на ваше рішення|Espera tu decisión|Wartet auf deine Entscheidung|Attend votre décision
allow|Allow|Дозволити|Permitir|Erlauben|Autoriser
deny|Reject|Відхилити|Rechazar|Ablehnen|Refuser
sent|Sent|Надіслано|Enviado|Gesendet|Envoyé
stop|Stop|Зупинити|Detener|Stoppen|Arrêter
write|Message|Повідомлення|Mensaje|Nachricht|Message
send|Send|Надіслати|Enviar|Senden|Envoyer
disconnect|Disconnect|Від’єднати|Desconectar|Trennen|Déconnecter
empty|No messages yet. Write the first one.|Повідомлень ще немає. Напишіть перше.|Aún no hay mensajes. Escribe el primero.|Noch keine Nachrichten. Schreib die erste.|Aucun message. Écrivez le premier.
notSent|Not sent. Try again.|Не надіслано. Спробуйте ще раз.|No se envió. Inténtalo de nuevo.|Nicht gesendet. Versuche es erneut.|Non envoyé. Réessayez.
refused|The computer did not accept this. The agent may still be busy.|Комп’ютер цього не прийняв. Можливо, агент ще зайнятий.|El ordenador no lo aceptó. Puede que el agente siga ocupado.|Der Computer hat das nicht angenommen. Der Agent ist vielleicht noch beschäftigt.|L’ordinateur ne l’a pas accepté. L’agent est peut-être encore occupé.
modeAsk|Asks before changes|Питає перед змінами|Pregunta antes de cambiar|Fragt vor Änderungen|Demande avant de modifier
modeEdits|Edits files by itself|Сам змінює файли|Edita archivos por su cuenta|Bearbeitet Dateien selbst|Modifie les fichiers seul
modeFull|Full access|Повний доступ|Acceso completo|Voller Zugriff|Accès complet
modePlan|Plan only|Лише план|Solo plan|Nur Plan|Plan seulement
stepRun|Command|Команда|Comando|Befehl|Commande
stepEdit|File change|Зміна файлу|Cambio de archivo|Dateiänderung|Modification de fichier
stepOther|Step|Крок|Paso|Schritt|Étape
messages|Chat|Чат|Chat|Chat|Chat
`;

const order: readonly Language[] = ["en", "uk", "es", "de", "fr"];
const table = new Map(rows.trim().split("\n").map((row) => {
  const [key, ...values] = row.split("|");
  return [key, values] as const;
}));

export const remoteCopy = (language: Language) => (key: string) => {
  const values = table.get(key);
  return values?.[order.indexOf(language)] ?? values?.[0] ?? key;
};
