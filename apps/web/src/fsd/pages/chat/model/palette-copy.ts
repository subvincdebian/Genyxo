import type { Language } from "@/shared/i18n";

const rows = `
c.new|New chat|Новий чат|Nuevo chat|Neuer Chat|Nouveau chat
c.effort|Change model|Змінити модель|Cambiar modelo|Modell wechseln|Changer de modèle
h.effort|Pick another AI model|Вибрати іншу модель ШІ|Elige otro modelo de IA|Ein anderes KI-Modell wählen|Choisir un autre modèle d’IA
c.voice|Start voice conversation|Почати голосову розмову|Iniciar conversación de voz|Sprachgespräch starten|Démarrer une conversation vocale
h.voice|Talk, show your screen or camera|Говоріть, показуйте екран або камеру|Habla, muestra la pantalla o la cámara|Sprechen, Bildschirm oder Kamera zeigen|Parler, montrer l’écran ou la caméra
c.web|Search the web|Пошук в інтернеті|Buscar en la web|Im Web suchen|Rechercher sur le web
h.web|For the next message|Для наступного повідомлення|Para el próximo mensaje|Für die nächste Nachricht|Pour le prochain message
c.research|Deep research|Глибоке дослідження|Investigación profunda|Tiefe Recherche|Recherche approfondie
h.research|A detailed report with sources|Докладний звіт із джерелами|Un informe detallado con fuentes|Ein ausführlicher Bericht mit Quellen|Un rapport détaillé avec sources
c.agent|Agent mode|Режим агента|Modo agente|Agentenmodus|Mode agent
h.agent|Plans and does the task, asks before sending|Планує й виконує завдання, питає перед надсиланням|Planifica y hace la tarea, pregunta antes de enviar|Plant und erledigt die Aufgabe, fragt vor dem Senden|Planifie et exécute la tâche, demande avant d’envoyer
c.skills|Use a skill|Застосувати навичку|Usar una habilidad|Skill verwenden|Utiliser une compétence
h.skills|Apply saved instructions to the next message|Додати збережені інструкції до повідомлення|Aplica instrucciones guardadas al próximo mensaje|Gespeicherte Anweisungen auf die nächste Nachricht anwenden|Appliquer des instructions enregistrées au prochain message
c.projects|Open a project|Відкрити проєкт|Abrir un proyecto|Projekt öffnen|Ouvrir un projet
c.attach|Attach files|Прикріпити файли|Adjuntar archivos|Dateien anhängen|Joindre des fichiers
c.dictate|Dictate|Диктувати|Dictar|Diktieren|Dicter
h.dictate|Speak instead of typing|Говоріть замість набору|Habla en vez de escribir|Sprechen statt tippen|Parler au lieu de taper
c.focus|Focus message editor|Перейти до поля повідомлення|Ir al campo de mensaje|Zum Nachrichtenfeld|Aller au champ de message
c.copyLast|Copy last response|Копіювати останню відповідь|Copiar la última respuesta|Letzte Antwort kopieren|Copier la dernière réponse
c.copyCode|Copy last code block|Копіювати останній код|Copiar el último bloque de código|Letzten Codeblock kopieren|Copier le dernier bloc de code
c.editLast|Edit last message|Змінити останнє повідомлення|Editar el último mensaje|Letzte Nachricht bearbeiten|Modifier le dernier message
c.stop|Stop generating|Зупинити відповідь|Detener la respuesta|Antwort stoppen|Arrêter la réponse
c.delete|Delete current chat|Видалити цей чат|Eliminar este chat|Diesen Chat löschen|Supprimer ce chat
c.prevChat|Previous chat|Попередній чат|Chat anterior|Vorheriger Chat|Chat précédent
c.nextChat|Next chat|Наступний чат|Chat siguiente|Nächster Chat|Chat suivant
c.sidebar|Toggle sidebar|Показати чи сховати панель|Mostrar u ocultar la barra|Seitenleiste ein- oder ausblenden|Afficher ou masquer la barre
c.library|Open Library|Відкрити бібліотеку|Abrir la biblioteca|Bibliothek öffnen|Ouvrir la bibliothèque
c.scheduled|Open Scheduled tasks|Відкрити розклад|Abrir las tareas programadas|Geplante Aufgaben öffnen|Ouvrir les tâches planifiées
c.plugins|Open Plugins|Відкрити плагіни|Abrir los plugins|Plugins öffnen|Ouvrir les plugins
c.maps|Open Maps|Відкрити мапи|Abrir los mapas|Karten öffnen|Ouvrir les cartes
c.instructions|Custom instructions|Власні інструкції|Instrucciones personalizadas|Eigene Anweisungen|Instructions personnalisées
c.settings|Open settings|Відкрити налаштування|Abrir ajustes|Einstellungen öffnen|Ouvrir les réglages
c.help|Keyboard shortcuts|Гарячі клавіші|Atajos de teclado|Tastenkürzel|Raccourcis clavier
s.general|General|Загальні|General|Allgemein|Général
s.profile|Profile|Профіль|Perfil|Profil|Profil
s.personalization|Personalization|Персоналізація|Personalización|Personalisierung|Personnalisation
s.pets|Pets|Улюбленці|Mascotas|Haustiere|Compagnons
s.appearance|Appearance|Вигляд|Apariencia|Darstellung|Apparence
s.notifications|Notifications|Сповіщення|Notificaciones|Benachrichtigungen|Notifications
s.security|Security|Безпека|Seguridad|Sicherheit|Sécurité
s.voice|Voice|Голос|Voz|Stimme|Voix
s.keyboard|Keyboard|Клавіатура|Teclado|Tastatur|Clavier
s.archive|Archived chats|Архів чатів|Chats archivados|Archivierte Chats|Chats archivés
s.billing|Credits & billing|Кредити й оплата|Créditos y facturación|Guthaben & Abrechnung|Crédits et facturation
s.usage|Usage|Використання|Uso|Nutzung|Utilisation
s.referrals|Referrals|Запрошення|Referidos|Empfehlungen|Parrainage
all|All|Усе|Todo|Alle|Tout
chats|Chats|Чати|Chats|Chats|Chats
projects|Projects|Проєкти|Proyectos|Projekte|Projets
library|Library|Бібліотека|Biblioteca|Bibliothek|Bibliothèque
scheduled|Scheduled|Розклад|Programadas|Geplant|Planifiées
plugins|Plugins|Плагіни|Plugins|Plugins|Plugins
actions|Actions|Дії|Acciones|Aktionen|Actions
models|Models|Моделі|Modelos|Modelle|Modèles
skills|Skills|Навички|Habilidades|Skills|Compétences
settings|Settings|Налаштування|Ajustes|Einstellungen|Réglages
quick|Quick actions|Швидкі дії|Acciones rápidas|Schnellaktionen|Actions rapides
recent|Recents|Нещодавні|Recientes|Zuletzt|Récents
search|Search workspace|Пошук у просторі|Buscar en el espacio|Im Arbeitsbereich suchen|Rechercher dans l’espace
placeholder|Search chats, projects, files and actions|Пошук чатів, проєктів, файлів і дій|Busca chats, proyectos, archivos y acciones|Chats, Projekte, Dateien und Aktionen suchen|Rechercher chats, projets, fichiers et actions
find|Search in “{name}”|Пошук у «{name}»|Buscar en «{name}»|In „{name}“ suchen|Rechercher dans « {name} »
clear|Clear|Очистити|Borrar|Leeren|Effacer
close|Close|Закрити|Cerrar|Schließen|Fermer
types|Type|Тип|Tipo|Typ|Type
open|Open|Відкрити|Abrir|Öffnen|Ouvrir
move|Navigate|Вибір|Navegar|Auswählen|Naviguer
allKeys|All shortcuts|Усі клавіші|Todos los atajos|Alle Kürzel|Tous les raccourcis
chat|Chat|Чат|Chat|Chat|Chat
project|Project|Проєкт|Proyecto|Projekt|Projet
plugin|Plugin|Плагін|Plugin|Plugin|Plugin
connected|Connected|Підключено|Conectado|Verbunden|Connecté
image|Image|Зображення|Imagen|Bild|Image
video|Video|Відео|Vídeo|Video|Vidéo
document|Document|Документ|Documento|Dokument|Document
free|Free|Безкоштовно|Gratis|Kostenlos|Gratuit
credits|{count} credits a message|{count} кредитів за повідомлення|{count} créditos por mensaje|{count} Credits pro Nachricht|{count} crédits par message
auto|Picks the best model for each message|Обирає найкращу модель для кожного повідомлення|Elige el mejor modelo para cada mensaje|Wählt für jede Nachricht das beste Modell|Choisit le meilleur modèle pour chaque message
using|Now using {name}|Тепер працює {name}|Ahora se usa {name}|Jetzt aktiv: {name}|{name} est maintenant utilisé
ask|Ask your chats|Запитати свої чати|Preguntar a tus chats|Deine Chats fragen|Interroger vos chats
askHint|Answer “{name}” from everything you’ve discussed|Відповісти на «{name}» з усіх ваших розмов|Responder «{name}» con todo lo que has hablado|„{name}“ aus allen Gesprächen beantworten|Répondre à « {name} » à partir de tous vos échanges
asking|Looking through your chats…|Переглядаю ваші чати…|Revisando tus chats…|Deine Chats werden durchsucht…|Recherche dans vos chats…
answered|From your chats|З ваших чатів|De tus chats|Aus deinen Chats|D’après vos chats
retry|Try again|Спробувати ще раз|Reintentar|Erneut versuchen|Réessayer
you|You|Ви|Tú|Du|Vous
assistant|Assistant|Асистент|Asistente|Assistent|Assistant
none|Nothing matches “{name}”|Нічого не знайдено за запитом «{name}»|Nada coincide con «{name}»|Keine Treffer für „{name}“|Aucun résultat pour « {name} »
nothing|Nothing here yet|Тут поки порожньо|Aún no hay nada aquí|Noch nichts hier|Rien pour l’instant
failed|This list could not be loaded|Не вдалося завантажити список|No se pudo cargar esta lista|Diese Liste konnte nicht geladen werden|Impossible de charger cette liste
loading|Loading|Завантаження|Cargando|Wird geladen|Chargement`;

const LANGUAGES: readonly Language[] = ["en", "uk", "es", "de", "fr"];
const copy = new Map(rows.trim().split("\n").map((row) => { const [key, ...values] = row.split("|"); return [key, values] as const; }));

export function paletteText(lang: Language) {
  const at = Math.max(0, LANGUAGES.indexOf(lang));
  return (key: string, values: Record<string, string | number> = {}) => {
    const text = copy.get(key)?.[at] ?? copy.get(key)?.[0] ?? "";
    return Object.entries(values).reduce((result, [name, value]) => result.replace(`{${name}}`, String(value)), text);
  };
}
export type PaletteText = ReturnType<typeof paletteText>;
