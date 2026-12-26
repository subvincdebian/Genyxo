"use client";
import { useCallback } from "react";
import { useLanguage, type Language } from "@/shared/i18n";

const rows = `
projects|Проєкти|Proyectos|Projekte|Projets
newProject|Новий проєкт|Nuevo proyecto|Neues Projekt|Nouveau projet
createProject|Створити проєкт|Crear proyecto|Projekt erstellen|Créer un projet
create|Створити|Crear|Erstellen|Créer
cancel|Скасувати|Cancelar|Abbrechen|Annuler
add|Додати|Añadir|Hinzufügen|Ajouter
remove|Прибрати|Quitar|Entfernen|Retirer
retry|Спробувати ще раз|Reintentar|Erneut versuchen|Réessayer
search|Пошук|Buscar|Suchen|Rechercher
noResults|Нічого не знайдено|Sin resultados|Keine Ergebnisse|Aucun résultat
projectName|Назва проєкту|Nombre del proyecto|Projektname|Nom du projet
projectNamePlaceholder|Подорож до Копенгагена|Viaje a Copenhague|Reise nach Kopenhagen|Voyage à Copenhague
projectIcon|Значок проєкту|Icono del proyecto|Projektsymbol|Icône du projet
searchIcons|Пошук значків|Buscar iconos|Symbole suchen|Rechercher des icônes
clear|Очистити|Borrar|Zurücksetzen|Effacer
workOn|Над чим працюєте? (необов’язково)|¿En qué quieres trabajar? (opcional)|Woran möchtest du arbeiten? (optional)|Sur quoi travaillez-vous ? (facultatif)
workOnHint|Genyxo врахує це в кожному чаті проєкту|Genyxo lo tendrá en cuenta en cada chat del proyecto|Genyxo berücksichtigt das in jedem Chat des Projekts|Genyxo en tiendra compte dans chaque chat du projet
context|Контекст|Contexto|Kontext|Contexte
contextOptional|Контекст (необов’язково)|Contexto (opcional)|Kontext (optional)|Contexte (facultatif)
dropHere|Перетягніть файли чи теку або додайте…|Arrastra archivos o una carpeta, o añade…|Dateien oder einen Ordner hierher ziehen oder hinzufügen…|Déposez des fichiers ou un dossier, ou ajoutez…
addContext|Додати контекст|Añadir contexto|Kontext hinzufügen|Ajouter du contexte
addRepository|Додати репозиторій|Añadir repositorio|Repository hinzufügen|Ajouter un dépôt
changeRepository|Змінити репозиторій|Cambiar repositorio|Repository ändern|Changer de dépôt
repository|Репозиторій GitHub|Repositorio de GitHub|GitHub-Repository|Dépôt GitHub
link|Посилання|Enlace|Link|Lien
repositoryHint|Genyxo читає код через ваш плагін GitHub. Спершу підключіть його у «Плагінах».|Genyxo lee el código con tu propio plugin de GitHub. Conéctalo primero en Plugins.|Genyxo liest den Code über dein eigenes GitHub-Plugin. Verbinde es zuerst unter Plugins.|Genyxo lit le code avec votre propre plugin GitHub. Connectez-le d’abord dans Plugins.
addChats|Додати чати|Añadir chats|Chats hinzufügen|Ajouter des chats
noFreeChats|Немає вільних чатів|No hay chats libres|Keine freien Chats|Aucun chat libre
uploadFiles|Завантажити файли|Subir archivos|Dateien hochladen|Importer des fichiers
uploadFolder|Завантажити теку|Subir carpeta|Ordner hochladen|Importer un dossier
fromLibrary|Додати з бібліотеки|Añadir de la biblioteca|Aus der Bibliothek hinzufügen|Ajouter depuis la bibliothèque
noDocuments|Документів ще немає|Aún no hay documentos|Noch keine Dokumente|Aucun document pour l’instant
filesSkipped|Додано {added} з {total}. У проєкті до 20 текстових документів, PDF чи DOCX до 3 МБ; зображення, архіви, ключі та службові файли пропускаються.|Se añadieron {added} de {total}. Un proyecto admite hasta 20 documentos de texto, PDF o DOCX de hasta 3 MB; se omiten imágenes, archivos comprimidos, claves y archivos de servicio.|{added} von {total} hinzugefügt. Ein Projekt fasst bis zu 20 Text-, PDF- oder DOCX-Dokumente bis 3 MB; Bilder, Archive, Schlüssel und Systemdateien werden übersprungen.|{added} sur {total} ajoutés. Un projet contient jusqu’à 20 documents texte, PDF ou DOCX de 3 Mo max. ; images, archives, clés et fichiers de service sont ignorés.
contextFailed|Проєкт створено, але частину контексту не додано.|El proyecto se creó, pero parte del contexto no se añadió.|Das Projekt wurde erstellt, aber ein Teil des Kontexts fehlt.|Le projet est créé, mais une partie du contexte n’a pas été ajoutée.
enterName|Введіть назву|Introduce un nombre|Gib einen Namen ein|Saisissez un nom
saveFailed|Не вдалося зберегти проєкт|No se pudo guardar el proyecto|Das Projekt konnte nicht gespeichert werden|Impossible d’enregistrer le projet
searchProjects|Пошук проєктів|Buscar proyectos|Projekte durchsuchen|Rechercher des projets
sortBy|Сортувати за|Ordenar por|Sortieren nach|Trier par
lastUpdated|Датою зміни|Última actualización|Letzte Änderung|Dernière modification
created|Датою створення|Fecha de creación|Erstellungsdatum|Date de création
aToZ|Назвою|De la A a la Z|A bis Z|De A à Z
show|Показати|Mostrar|Anzeigen|Afficher
active|Активні|Activos|Aktive|Actifs
archive|Архів|Archivo|Archiv|Archives
pinned|Закріплені|Fijados|Angeheftet|Épinglés
allProjects|Усі проєкти|Todos los proyectos|Alle Projekte|Tous les projets
noProjects|Проєктів ще немає|Aún no hay proyectos|Noch keine Projekte|Aucun projet pour l’instant
noProjectsHint|Проєкт тримає разом чати, файли та інструкції з однієї теми.|Un proyecto reúne chats, archivos e instrucciones sobre un mismo tema.|Ein Projekt hält Chats, Dateien und Anweisungen zu einem Thema zusammen.|Un projet réunit les chats, fichiers et instructions d’un même sujet.
archiveEmpty|Архів порожній|El archivo está vacío|Das Archiv ist leer|Les archives sont vides
openNewTab|Відкрити в новій вкладці|Abrir en una pestaña nueva|In neuem Tab öffnen|Ouvrir dans un nouvel onglet
pin|Закріпити|Fijar|Anheften|Épingler
unpin|Відкріпити|Desfijar|Lösen|Désépingler
markUnread|Позначити непрочитаним|Marcar como no leído|Als ungelesen markieren|Marquer comme non lu
markRead|Позначити прочитаним|Marcar como leído|Als gelesen markieren|Marquer comme lu
unread|Непрочитане|Sin leer|Ungelesen|Non lu
copyLink|Копіювати посилання|Copiar enlace|Link kopieren|Copier le lien
linkCopied|Посилання скопійовано. Воно відкривається лише у вашому акаунті.|Enlace copiado. Solo se abre en tu cuenta.|Link kopiert. Er öffnet sich nur in deinem Konto.|Lien copié. Il ne s’ouvre que dans votre compte.
linkFailed|Посилання не скопіювалося|No se copió el enlace|Der Link wurde nicht kopiert|Le lien n’a pas été copié
muteOn|Вимкнути сповіщення|Desactivar notificaciones|Benachrichtigungen ausschalten|Désactiver les notifications
muteOff|Увімкнути сповіщення|Activar notificaciones|Benachrichtigungen einschalten|Activer les notifications
settings|Налаштування|Ajustes|Einstellungen|Paramètres
toArchive|В архів|Archivar|Archivieren|Archiver
fromArchive|Повернути з архіву|Restaurar del archivo|Aus dem Archiv holen|Restaurer
archived|Проєкт в архіві|Proyecto archivado|Projekt archiviert|Projet archivé
restored|Проєкт повернуто|Proyecto restaurado|Projekt wiederhergestellt|Projet restauré
delete|Видалити|Eliminar|Löschen|Supprimer
deleteHint|Чати залишаться поза проєктом. Інструкції, файли й пам’ять проєкту буде видалено назавжди.|Los chats se conservarán fuera del proyecto. Sus instrucciones, archivos y memoria se eliminarán para siempre.|Die Chats bleiben außerhalb des Projekts erhalten. Anweisungen, Dateien und Projektgedächtnis werden endgültig gelöscht.|Les chats seront conservés hors du projet. Ses instructions, fichiers et sa mémoire seront définitivement supprimés.
projectActions|Дії з проєктом|Acciones del proyecto|Projektaktionen|Actions du projet
newChat|Новий чат|Nuevo chat|Neuer Chat|Nouveau chat
instructions|Інструкції|Instrucciones|Anweisungen|Instructions
notSet|Не задано.|Sin definir.|Nicht festgelegt.|Non définies.
edit|Змінити|Editar|Bearbeiten|Modifier
chats|Чати|Chats|Chats|Chats
noChats|Тут ще немає чатів.|Aún no hay chats aquí.|Hier gibt es noch keine Chats.|Aucun chat ici pour l’instant.
moreChats|Показати старіші|Mostrar anteriores|Ältere anzeigen|Afficher les plus anciens
notFound|Проєкт не знайдено|Proyecto no encontrado|Projekt nicht gefunden|Projet introuvable
notFoundHint|Його видалено або він належить іншому акаунту.|Se eliminó o pertenece a otra cuenta.|Es wurde gelöscht oder gehört zu einem anderen Konto.|Il a été supprimé ou appartient à un autre compte.
fileRemove|Файл більше не використовуватиметься в проєкті.|El archivo dejará de usarse en este proyecto.|Die Datei wird in diesem Projekt nicht mehr verwendet.|Le fichier ne sera plus utilisé dans ce projet.
`;

const languages = ["uk", "es", "de", "fr"] as const;
const copy: Partial<Record<Language, Record<string, string>>> = Object.fromEntries(languages.map((language, index) => [language, Object.fromEntries(rows.trim().split("\n").map((row) => { const parts = row.split("|"); return [parts[0], parts[index + 1]]; }))]));

export function useProjectCopy() {
  const { lang } = useLanguage();
  return useCallback((key: string, english: string) => copy[lang]?.[key] || english, [lang]);
}
