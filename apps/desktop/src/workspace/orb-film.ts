import sheet from "./orb-film.webp";

const SIZE = 224;
const COLUMNS = 8;
const FRAMES = 80;
const HOLD = 150;
const STEP = 45;

export function playOrbFilm(
  canvas: HTMLCanvasElement,
  pixels: number,
  onReady: () => void,
) {
  const paper = canvas.getContext("2d");
  if (!paper) return null;
  canvas.width = pixels;
  canvas.height = pixels;
  const film = new Image();
  let running = false;
  let ready = false;
  let gone = false;
  let frame = 0;
  let before = 0;
  let spent = 0;
  const put = (index: number, alpha: number) => {
    const at = index % FRAMES;
    paper.globalAlpha = alpha;
    paper.drawImage(
      film,
      (at % COLUMNS) * SIZE,
      Math.floor(at / COLUMNS) * SIZE,
      SIZE,
      SIZE,
      0,
      0,
      pixels,
      pixels,
    );
  };
  const paint = () => {
    const place = (spent / HOLD) % FRAMES;
    const index = Math.floor(place);
    paper.clearRect(0, 0, pixels, pixels);
    put(index, 1);
    put(index + 1, place - index);
  };
  const tick = (time: number) => {
    if (time - before >= STEP) {
      spent += Math.min(time - before, HOLD);
      before = time;
      paint();
    }
    frame = requestAnimationFrame(tick);
  };
  const sync = () => {
    cancelAnimationFrame(frame);
    if (!ready || !running) return;
    before = performance.now();
    frame = requestAnimationFrame(tick);
  };
  film.src = sheet;
  film.decode().then(
    () => {
      if (gone) return;
      ready = true;
      paint();
      onReady();
      sync();
    },
    () => undefined,
  );
  return {
    setRunning(next: boolean) {
      running = next;
      sync();
    },
    dispose() {
      gone = true;
      cancelAnimationFrame(frame);
    },
  };
}
