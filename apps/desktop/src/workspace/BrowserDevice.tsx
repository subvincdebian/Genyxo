import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import {
  deviceOf,
  fits,
  devices,
  fitted,
  sized,
  turned,
  type Size,
} from "./browser-devices";
import { usePreferences } from "./preferences-context";
import { Icon, IconButton, Menu } from "./ui";

const ROOM = 44;
const edges = {
  left: [-1, 0],
  right: [1, 0],
  bottom: [0, 1],
  "corner is-left": [-1, 1],
  "corner is-right": [1, 1],
} as const;

export function useRoom(stage: RefObject<HTMLElement | null>): Size | null {
  const [room, setRoom] = useState<Size | null>(null);
  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    const watch = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setRoom({ width: width - ROOM, height: height - ROOM });
    });
    watch.observe(element);
    return () => watch.disconnect();
  }, [stage]);
  return room && room.width > 40 && room.height > 40 ? room : null;
}

function Measure({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const done = () => {
    if (typed !== null && Number(typed)) onChange(Number(typed));
    setTyped(null);
  };
  return (
    <input
      inputMode="numeric"
      aria-label={label}
      value={typed ?? value}
      maxLength={4}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setTyped(event.target.value.replace(/\D/g, ""))}
      onBlur={done}
      onKeyDown={(event) => {
        if (event.key === "Enter") done();
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        setTyped(null);
        onChange(
          value +
            (event.key === "ArrowUp" ? 1 : -1) * (event.shiftKey ? 10 : 1),
        );
      }}
    />
  );
}

export function DeviceBar({
  size,
  room,
  scale,
  onSize,
}: {
  size: Size;
  room: Size | null;
  scale: number;
  onSize: (size: Size | null) => void;
}) {
  const { t } = usePreferences();
  const known = deviceOf(size);
  const change = (next: Partial<Size>) => onSize(sized({ ...size, ...next }));
  return (
    <div
      className="gx-browser-device"
      role="toolbar"
      aria-label={t("Device size", "Размер устройства")}
    >
      <Menu
        className="gx-device-name"
        label={t("Device", "Устройство")}
        trigger={
          <>
            <span>{known?.name ?? t("Custom size", "Свой размер")}</span>
            <Icon name="down" />
          </>
        }
        items={devices.map((device) => ({
          label: device.name,
          value: `${device.width} × ${device.height}`,
          checked: device === known,
          disabled: !fits(device, room),
          hint: fits(device, room)
            ? undefined
            : t("Widen the panel first", "Сначала расширьте панель"),
          onSelect: () => onSize(device),
        }))}
      />
      <span className="gx-device-size">
        <Measure
          label={t("Page width", "Ширина страницы")}
          value={size.width}
          onChange={(width) => change({ width })}
        />
        <i aria-hidden="true">×</i>
        <Measure
          label={t("Page height", "Высота страницы")}
          value={size.height}
          onChange={(height) => change({ height })}
        />
      </span>
      <IconButton
        icon="rotate"
        label={t("Rotate", "Повернуть")}
        onClick={() => onSize(turned(size))}
      />
      <output title={t("Shown at", "Показано в масштабе")}>
        {Math.round(scale * 100)}%
      </output>
      <IconButton
        icon="close"
        label={t("Back to full width", "Вернуть всю ширину")}
        onClick={() => onSize(null)}
      />
    </div>
  );
}

export function DeviceFrame({
  size,
  room,
  onSize,
  children,
}: {
  size: Size | null;
  room: Size | null;
  onSize: (size: Size) => void;
  children: ReactNode;
}) {
  const { t } = usePreferences();
  const grab = useRef<{ x: number; y: number; size: Size } | null>(null);
  if (!size || !room) return children;
  const { width, height, scale } = fitted(size, room);
  const pull =
    (across: number, down: number) => (event: PointerEvent<HTMLElement>) => {
      const from = grab.current;
      if (!from) return;
      onSize(
        sized({
          width:
            from.size.width + ((event.clientX - from.x) * across * 2) / scale,
          height: from.size.height + ((event.clientY - from.y) * down) / scale,
        }),
      );
    };
  const press =
    (across: number, down: number) => (event: KeyboardEvent<HTMLElement>) => {
      const step = event.shiftKey ? 50 : 10;
      const x =
        event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      const y =
        event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
      if (!(x && across) && !(y && down)) return;
      event.preventDefault();
      onSize(
        sized({
          width: size.width + (across ? x * step : 0),
          height: size.height + (down ? y * step : 0),
        }),
      );
    };
  return (
    <div className="gx-device" style={{ width, height }}>
      {children}
      {Object.entries(edges).map(([name, [across, down]]) => (
        <span
          key={name}
          className={`gx-device-edge is-${name}`}
          role="slider"
          tabIndex={down && across ? -1 : 0}
          aria-label={
            across
              ? t("Page width", "Ширина страницы")
              : t("Page height", "Высота страницы")
          }
          aria-valuenow={across ? size.width : size.height}
          onKeyDown={press(across, down)}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            grab.current = { x: event.clientX, y: event.clientY, size };
          }}
          onPointerMove={pull(across, down)}
          onPointerUp={() => (grab.current = null)}
          onPointerCancel={() => (grab.current = null)}
        />
      ))}
    </div>
  );
}
