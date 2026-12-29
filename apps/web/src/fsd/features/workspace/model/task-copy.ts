"use client";
import { useMemo } from "react";
import { useLanguage, type Language } from "@/shared/i18n";
import type { Repeat, ScheduledTask } from "./scheduled-tasks";

const rows = `
once|Один раз|Una vez|Einmal|Une fois
daily|Щодня|Cada día|Täglich|Tous les jours
weekdays|У будні|Entre semana|Werktags|En semaine
weekly|Щотижня|Cada semana|Wöchentlich|Toutes les semaines
monthly|Щомісяця|Cada mes|Monatlich|Tous les mois
active|Активне|Activa|Aktiv|Active
paused|Призупинено|En pausa|Pausiert|En pause
completed|Завершено|Completada|Abgeschlossen|Terminée
running|Виконується…|En curso…|Läuft…|En cours…
failed|Останній запуск не вдався|La última ejecución falló|Letzter Lauf fehlgeschlagen|La dernière exécution a échoué
task|Завдання за розкладом|Tarea programada|Geplante Aufgabe|Tâche planifiée
newTask|Нове завдання|Nueva tarea|Neue Aufgabe|Nouvelle tâche
name|Назва|Nombre|Name|Nom
namePlaceholder|Ранковий огляд|Resumen matutino|Morgenüberblick|Briefing du matin
instructions|Що зробити|Qué hacer|Was zu tun ist|Que faire
instructionsPlaceholder|Щоранку збирай головні новини про ШІ з посиланнями|Reúne cada mañana las noticias clave de IA con enlaces|Sammle jeden Morgen die wichtigsten KI-News mit Links|Rassemble chaque matin l’essentiel de l’actualité IA avec des liens
when|Коли|Cuándo|Wann|Quand
schedule|Розклад|Programación|Zeitplan|Planification
details|Подробиці|Detalles|Details|Détails
repeat|Повторення|Repetición|Wiederholung|Répétition
date|Дата|Fecha|Datum|Date
starts|Починаючи з|A partir del|Beginnt am|À partir du
time|Час|Hora|Uhrzeit|Heure
timezone|Часовий пояс|Zona horaria|Zeitzone|Fuseau horaire
advanced|Додатково|Avanzado|Erweitert|Avancé
model|Модель|Modelo|Modell|Modèle
credits|кредитів|créditos|Credits|crédits
project|Проєкт|Proyecto|Projekt|Projet
noProject|Без проєкту|Sin proyecto|Kein Projekt|Aucun projet
newChat|Новий чат для кожного запуску|Nuevo chat en cada ejecución|Neuer Chat für jeden Lauf|Nouveau chat à chaque exécution
newChatHint|Інакше всі відповіді збираються в одному чаті|Si no, todas las respuestas quedan en un chat|Sonst landen alle Antworten in einem Chat|Sinon, toutes les réponses restent dans un seul chat
notify|Сповіщення|Notificaciones|Benachrichtigungen|Notifications
notifyAll|Про кожен запуск|En cada ejecución|Bei jedem Lauf|À chaque exécution
notifyErrors|Лише про помилки|Solo errores|Nur bei Fehlern|Erreurs seulement
notifyNone|Вимкнено|Desactivadas|Aus|Désactivées
cancel|Скасувати|Cancelar|Abbrechen|Annuler
create|Створити|Crear|Erstellen|Créer
enterInstructions|Опишіть, що зробити|Describe qué hacer|Beschreibe, was zu tun ist|Décrivez ce qu’il faut faire
createFailed|Не вдалося додати завдання|No se pudo añadir la tarea|Aufgabe konnte nicht hinzugefügt werden|Impossible d’ajouter la tâche
saveFailed|Не вдалося зберегти|No se pudo guardar|Speichern fehlgeschlagen|Échec de l’enregistrement
runNow|Запустити зараз|Ejecutar ahora|Jetzt ausführen|Exécuter maintenant
started|Завдання запущено|Tarea iniciada|Aufgabe gestartet|Tâche lancée
pause|Призупинити|Pausar|Pausieren|Mettre en pause
resume|Відновити|Reanudar|Fortsetzen|Reprendre
openChat|Відкрити чат|Abrir chat|Chat öffnen|Ouvrir le chat
edit|Редагувати|Editar|Bearbeiten|Modifier
delete|Видалити|Eliminar|Löschen|Supprimer
deleteQuestion|Видалити завдання? Минулі відповіді залишаться в чаті.|¿Eliminar la tarea? Las respuestas anteriores siguen en el chat.|Aufgabe löschen? Frühere Antworten bleiben im Chat.|Supprimer la tâche ? Les réponses passées restent dans le chat.
deleted|Видалено|Eliminada|Gelöscht|Supprimée
wasDeleted|Це завдання видалено.|Esta tarea se eliminó.|Diese Aufgabe wurde gelöscht.|Cette tâche a été supprimée.
open|Відкрити|Abrir|Öffnen|Ouvrir
actions|Дії із завданням|Acciones de la tarea|Aufgabenaktionen|Actions de la tâche
close|Закрити|Cerrar|Schließen|Fermer
wider|Ширше|Más ancho|Breiter|Élargir
narrower|Вужче|Más estrecho|Schmaler|Réduire
runsOn|Виконується в|Se ejecuta en|Läuft in|S’exécute sur
cloud|Хмара Genyxo|Nube de Genyxo|Genyxo-Cloud|Cloud Genyxo
location|Місце|Ubicación|Standort|Position
locationSaved|Збережено для карт і погоди|Guardada para mapas y tiempo|Für Karten und Wetter gespeichert|Enregistrée pour les cartes et la météo
lastRun|Останній запуск|Última ejecución|Letzter Lauf|Dernière exécution
runs|Запусків|Ejecuciones|Läufe|Exécutions
nextRun|Наступний запуск|Próxima ejecución|Nächste Ausführung|Prochaine exécution
pastRun|Оберіть час у майбутньому|Elige una hora futura|Wähle einen zukünftigen Zeitpunkt|Choisissez une heure ultérieure
next|Наступний|Próxima|Nächster|Prochaine
previousMonth|Попередній місяць|Mes anterior|Vorheriger Monat|Mois précédent
nextMonth|Наступний місяць|Mes siguiente|Nächster Monat|Mois suivant
onDay|Щомісяця, день|Cada mes, día|Monatlich, Tag|Chaque mois, jour
`;

const languages = ["uk", "es", "de", "fr"] as const;
const copy: Partial<Record<Language, Record<string, string>>> = Object.fromEntries(languages.map((language, index) => [language, Object.fromEntries(rows.trim().split("\n").map((row) => { const parts = row.split("|"); return [parts[0], parts[index + 1]]; }))]));
const english: Record<Repeat, string> = { once: "Once", daily: "Every day", weekdays: "Weekdays", weekly: "Every week", monthly: "Every month" };

export function useTaskCopy() {
  const { lang } = useLanguage();
  return useMemo(() => {
    const text = (key: string, fallback: string) => copy[lang]?.[key] || fallback;
    const repeat = (value: Repeat) => text(value, english[value]);
    const run = (value: string | null, timeZone: string) => {
      if (!value) return "";
      const date = new Date(value);
      try {
        const day = new Intl.DateTimeFormat(lang, { day: "numeric", month: "short", year: "numeric", timeZone }).format(date);
        const time = new Intl.DateTimeFormat(lang, { hour: "2-digit", minute: "2-digit", hour12: false, timeZone }).format(date);
        return `${day} · ${time}`;
      } catch { return date.toLocaleString(lang); }
    };
    const describe = (task: ScheduledTask) => {
      if (task.running) return text("running", "Running…");
      if (task.status === "completed") return text("completed", "Completed");
      if (task.status === "paused") return `${text("paused", "Paused")} · ${repeat(task.schedule.repeat)}`;
      if (task.schedule.repeat === "once") return run(task.nextRunAt, task.timezone);
      const weekday = new Date(`${task.schedule.date}T12:00:00Z`).toLocaleDateString(lang, { weekday: "long", timeZone: "UTC" });
      const every = task.schedule.repeat === "weekly" ? `${repeat("weekly")}, ${weekday}` : task.schedule.repeat === "monthly" ? `${text("onDay", "Monthly, day")} ${Number(task.schedule.date.slice(8))}` : repeat(task.schedule.repeat);
      return `${every} · ${task.schedule.time}`;
    };
    return { text, repeat, run, describe, lang };
  }, [lang]);
}
