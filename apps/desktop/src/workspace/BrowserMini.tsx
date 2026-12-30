import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { hostOf } from "./browser-address";
import { browserStore } from "./browser-instance";
import { usePreferences } from "./preferences-context";
import { signal } from "./signals";
import { calm } from "./theme";
import { IconButton } from "./ui";
import { MOVED, usePagePlace } from "./use-browser";

const EDGE = 16;
const TOP = 56;
const VIEW = 1_200;
const SPEED = 2 * Math.PI;
const RESPONSE = 0.4;
const sizes = { small: 344, large: 560 } as const;
type Point = Readonly<{ x: number; y: number }>;

const project = (speed: number) => ((speed / 1_000) * 0.99) / (1 - 0.99);
const rubber = (over: number) => (over * 0.55 * 300) / (300 + 0.55 * over);
const held = (value: number, least: number, most: number) =>
  value < least
    ? least - rubber(least - value)
    : value > most
      ? most + rubber(value - most)
      : value;

function useCorner(size: number) {
  const box = useRef<HTMLDivElement>(null);
  const at = useRef<Point>({ x: 0, y: 0 });
  const corner = useRef({ right: true, bottom: true });
  const motion = useRef(0);
  const put = (point: Point) => {
    at.current = point;
    if (box.current)
      box.current.style.translate = `${Math.round(point.x)}px ${Math.round(point.y)}px`;
    window.dispatchEvent(new Event(MOVED));
  };
  const room = () => {
    const { offsetWidth: width, offsetHeight: height } =
      box.current ?? document.body;
    return {
      right: Math.max(EDGE, innerWidth - width - EDGE),
      bottom: Math.max(TOP, innerHeight - height - EDGE),
    };
  };
  const rest = (): Point => {
    const { right, bottom } = room();
    return {
      x: corner.current.right ? right : EDGE,
      y: corner.current.bottom ? bottom : TOP,
    };
  };
  const settle = (speed: Point, instant: boolean) => {
    cancelAnimationFrame(motion.current);
    if (instant || calm()) return put(rest());
    const pace = SPEED / RESPONSE;
    let speeds = speed;
    let last = performance.now();
    const step = (now: number) => {
      const part = Math.min(0.032, (now - last) / 1_000);
      last = now;
      const target = rest();
      const move = (value: number, goal: number, velocity: number) => {
        const gap = value - goal;
        const lead = velocity + pace * gap;
        const fade = Math.exp(-pace * part);
        return [
          goal + (gap + lead * part) * fade,
          (velocity - pace * lead * part) * fade,
        ] as const;
      };
      const [x, across] = move(at.current.x, target.x, speeds.x);
      const [y, down] = move(at.current.y, target.y, speeds.y);
      speeds = { x: across, y: down };
      if (
        Math.hypot(x - target.x, y - target.y) < 0.5 &&
        Math.hypot(across, down) < 8
      )
        return put(target);
      put({ x, y });
      motion.current = requestAnimationFrame(step);
    };
    motion.current = requestAnimationFrame(step);
  };
  const latest = useRef(settle);
  useEffect(() => {
    latest.current = settle;
  });
  useLayoutEffect(() => {
    latest.current({ x: 0, y: 0 }, true);
  }, [size]);
  useEffect(() => {
    const fit = () => latest.current({ x: 0, y: 0 }, true);
    window.addEventListener("resize", fit);
    return () => {
      window.removeEventListener("resize", fit);
      cancelAnimationFrame(motion.current);
    };
  }, []);

  const trail = useRef<{ at: Point; time: number }[]>([]);
  const grab = useRef<Point | null>(null);
  return {
    box,
    turn: (key: string) => {
      const next = { ...corner.current };
      if (key === "ArrowLeft") next.right = false;
      else if (key === "ArrowRight") next.right = true;
      else if (key === "ArrowUp") next.bottom = false;
      else if (key === "ArrowDown") next.bottom = true;
      else return false;
      corner.current = next;
      settle({ x: 0, y: 0 }, true);
      return true;
    },
    start: (point: Point) => {
      cancelAnimationFrame(motion.current);
      grab.current = {
        x: point.x - at.current.x,
        y: point.y - at.current.y,
      };
      trail.current = [{ at: point, time: performance.now() }];
    },
    move: (point: Point) => {
      const from = grab.current;
      if (!from) return;
      trail.current = [
        ...trail.current.slice(-5),
        { at: point, time: performance.now() },
      ];
      const { right, bottom } = room();
      put({
        x: held(point.x - from.x, EDGE, right),
        y: held(point.y - from.y, TOP, bottom),
      });
    },
    end: () => {
      if (!grab.current) return;
      grab.current = null;
      const last = trail.current.at(-1);
      const first = trail.current.find(
        ({ time }) => (last?.time ?? 0) - time < 90,
      );
      const time = Math.max(1, (last?.time ?? 0) - (first?.time ?? 0)) / 1_000;
      const fresh = performance.now() - (last?.time ?? 0) < 60;
      const speed =
        last && first && fresh
          ? {
              x: (last.at.x - first.at.x) / time,
              y: (last.at.y - first.at.y) / time,
            }
          : { x: 0, y: 0 };
      const { right, bottom } = room();
      corner.current = {
        right: at.current.x + project(speed.x) > (EDGE + right) / 2,
        bottom: at.current.y + project(speed.y) > (TOP + bottom) / 2,
      };
      settle(speed, false);
    },
  };
}

export function BrowserMini() {
  const id = useSyncExternalStore(browserStore.subscribe, browserStore.mini);
  return id ? <Mini key={id} id={id} /> : null;
}

function Mini({ id }: { id: string }) {
  const { t } = usePreferences();
  const tab = useSyncExternalStore(browserStore.subscribe, () =>
    browserStore.get(id),
  );
  const [large, setLarge] = useState(false);
  const width = large ? sizes.large : sizes.small;
  const frame = useRef<HTMLDivElement>(null);
  const still = usePagePlace(id, true, tab.live, frame, width / VIEW);
  const { box, start, move, end, turn } = useCorner(width);
  const back = () => {
    browserStore.shrink(null);
    signal("browser-tab", id);
  };
  const title = tab.title || hostOf(tab.url) || t("New tab", "Новая вкладка");
  return (
    <section
      ref={box}
      className="gx-mini"
      style={{ width }}
      aria-label={t("Mini browser window", "Мини-окно браузера")}
    >
      <header
        tabIndex={0}
        role="group"
        aria-label={t(
          "Drag to another corner, or use the arrow keys",
          "Перетащите в другой угол или нажимайте стрелки",
        )}
        onKeyDown={(event) => {
          if (event.target === event.currentTarget && turn(event.key))
            event.preventDefault();
        }}
        onDoubleClick={back}
        onPointerDown={(event) => {
          if (event.button !== 0 || (event.target as Element).closest("button"))
            return;
          event.currentTarget.setPointerCapture(event.pointerId);
          start({ x: event.clientX, y: event.clientY });
        }}
        onPointerMove={(event) =>
          event.buttons ? move({ x: event.clientX, y: event.clientY }) : end()
        }
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
      >
        <span title={title}>{title}</span>
        <IconButton
          icon={large ? "shrink" : "expand"}
          label={large ? t("Smaller", "Меньше") : t("Larger", "Больше")}
          onClick={() => setLarge(!large)}
        />
        <IconButton
          icon="sidebar"
          className="is-flipped"
          label={t("Return to the panel", "Вернуть в панель")}
          onClick={back}
        />
        <IconButton
          icon="close"
          label={t("Hide the mini window", "Убрать мини-окно")}
          onClick={() => browserStore.shrink(null)}
        />
      </header>
      <div
        ref={frame}
        className="gx-browser-page"
        style={{ height: Math.round(width * 0.625) }}
      >
        {still && <img src={still} alt="" draggable={false} />}
      </div>
    </section>
  );
}
