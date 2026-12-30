type Translate = (en: string, ru: string) => string;

const names: Readonly<Record<string, string>> = {
  "Searching the web": "Поиск в интернете",
  "Reading a page": "Чтение страниц",
  "Reading a file": "Чтение файлов",
  "Creating the file": "Создаю файл",
  "Editing the file": "Меняю файл",
  "Finding the right tool": "Подбор инструмента",
  "Generating image": "Создание изображения",
  "Generating video": "Создание видео",
  "Generating music": "Создание музыки",
  "Generating speech": "Озвучка",
  "Generating 3D model": "Создание 3D-модели",
  "Checking 3D generation": "Проверка 3D-модели",
  "Checking the weather": "Прогноз погоды",
  "Checking the time": "Точное время",
  "Checking the rate": "Курс валют",
  "Planning the route": "Построение маршрута",
  "Searching the map": "Поиск на карте",
  "Preparing attachments": "Подготовка файлов",
  "Loading conversation context": "Чтение истории чата",
  "Writing the answer": "Пишу ответ",
  "Response saved": "Сохраняю ответ",
};

export function stepName(step: string, t: Translate) {
  const handover = /^(.+) did not answer, asking (.+)$/.exec(step);
  if (handover) {
    const [, from, to] = handover;
    return t(
      `${from} did not answer, asking ${to}`,
      `${from} не отвечает, спрашиваю ${to}`,
    );
  }
  return Object.hasOwn(names, step) ? t(step, names[step]) : step;
}
