const screen = [
  /\b(?:my|the|this|current)\s+(?:screen|window|desktop)\b/i,
  /\b(?:on|at)\s+(?:my\s+|the\s+)?screen\b/i,
  /\bscreenshot\b/i,
  /скриншот|скрін|снимок экрана|знімок екрана/i,
  /(?:мо[йеёиюєї]\S*|на|этот|цей)\s+(?:экран|екран|рабоч\S+ стол|робоч\S+ ст[оі]л)/i,
  /(?:в|что в|що в|у)\s+(?:этом|моём|моем|цьому|моєму)\s+(?:окне|вікні)/i,
  /\b(?:mi|la|esta|en)\s+(?:pantalla|ventana)\b|captura de pantalla/i,
  /\b(?:meine[mnr]?|dem|diese[mnrs]?)\s+(?:bildschirm|fenster)\b|bildschirmfoto/i,
  /\b(?:mon|ma|l['’]|cette|cet)\s*(?:écran|fenêtre)|capture d['’]écran/i,
];

export const mentionsScreen = (text: string) =>
  screen.some((pattern) => pattern.test(text));
