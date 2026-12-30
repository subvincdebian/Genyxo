import type { ReactNode } from "react";
import { GenyxoIcon } from "@/shared/ui/genyxo-icons";
import "@/shared/styles/genyxo-icons.css";
import "./icons.css";

const shared = {
  search: "search",
  sidebar: "panel",
  compose: "new",
  folder: "folder",
  library: "library",
  plugin: "plugins",
  clock: "clock",
  plus: "plus",
  more: "more",
  pin: "pin",
  link: "link",
  grid: "grid",
  list: "list",
  archive: "archive",
  trash: "trash",
  pencil: "edit",
  check: "check",
  close: "close",
  settings: "settings",
  help: "help",
  forward: "arrow",
  back: "arrow-left",
  file: "file",
  image: "image",
  video: "video",
  spark: "sparkles",
  external: "external",
  share: "share",
  person: "user",
  info: "info",
  heart: "heart",
  play: "play",
  right: "chevron",
  send: "arrow-up",
  arrowDown: "arrow-down",
  mic: "mic",
  micOff: "mic-off",
  copy: "copy",
  download: "download",
  code: "code",
  branch: "branch",
  bolt: "bolt",
  bell: "bell",
  menu: "menu",
  lock: "lock",
  globe: "globe",
  desktop: "desktop",
  sound: "volume",
} as const;

const dot = (x: number, y: number, name = "", r = 0.9) => (
  <circle
    className={name}
    cx={x}
    cy={y}
    r={r}
    fill="currentColor"
    stroke="none"
  />
);
const frame = <rect x="3" y="4.5" width="14" height="11" rx="2" />;

const own = {
  key: (
    <>
      <circle cx="7" cy="13" r="3.5" />
      <path
        className="gi-draw"
        pathLength={1}
        d="M9.500 10.500 16.500 3.500M13.500 6.500l2.500 2.500"
      />
    </>
  ),
  heading: (
    <path
      className="gi-draw"
      pathLength={1}
      d="M4.500 6.500v-2h11v2M10 4.500v11M8 15.500h4"
    />
  ),
  layout: (
    <>
      <rect x="3" y="4" width="14" height="12" rx="2" />
      <path className="gi-draw" pathLength={1} d="M3 8.500h14M10 8.500V16" />
    </>
  ),
  record: (
    <>
      <circle cx="10" cy="10" r="7" />
      <circle
        className="gi-beat"
        cx="10"
        cy="10"
        r="3"
        fill="currentColor"
        stroke="none"
      />
    </>
  ),
  drive: (
    <>
      <path d="M3 11.5 5 4.8c.2-.8.8-1.3 1.6-1.3h6.8c.8 0 1.4.5 1.6 1.3l2 6.7" />
      <rect x="3" y="11.5" width="14" height="5" rx="1.6" />
      <path className="gi-beat" d="M13.5 14h.8" />
    </>
  ),
  eye: (
    <>
      <path
        className="gi-draw"
        pathLength={1}
        d="M2.500 10S5.200 5 10 5s7.500 5 7.500 5-2.700 5-7.500 5-7.500-5-7.500-5Z"
      />
      <circle className="gi-pop" cx="10" cy="10" r="2.200" />
    </>
  ),
  eyeOff: (
    <path
      className="gi-draw"
      pathLength={1}
      d="M4.600 6.800C3.200 8.200 2.500 10 2.500 10S5.200 15 10 15c1.300 0 2.400-.4 3.400-.9M8.300 5.200C8.800 5.100 9.400 5 10 5c4.800 0 7.500 5 7.500 5s-.6 1.200-1.800 2.500M3.500 3.500l13 13"
    />
  ),
  rotate: (
    <path
      className="gi-draw"
      pathLength={1}
      d="M3.500 8.500h8v8h-8ZM8 4.500h4.500a4 4 0 0 1 4 4V11M14.300 9.200l2.200 2.200 2.200-2.200"
    />
  ),
  slash: <path className="gi-draw" pathLength={1} d="M4.500 15.500l11-11" />,
  step: (
    <>
      <circle className="gi-pop" cx="10" cy="10" r="7" />
      <path
        className="gi-draw"
        pathLength={1}
        d="M8.500 8.200 10.300 7v6.300"
      />
    </>
  ),
  split: (
    <>
      <rect
        className="gi-pop"
        x="3"
        y="4.500"
        width="14"
        height="11"
        rx="2.500"
      />
      <path
        className="gi-draw"
        pathLength={1}
        d="M10 2.500v15M13 8.200h1.500M13 11.200h1.500"
      />
    </>
  ),
  mini: (
    <>
      <rect
        className="gi-pop"
        x="3"
        y="4.500"
        width="14"
        height="11"
        rx="2.500"
      />
      <path className="gi-draw" pathLength={1} d="M10.500 10h4v3h-4Z" />
    </>
  ),
  square: (
    <rect
      className="gi-pop"
      x="3.500"
      y="4.500"
      width="13"
      height="11"
      rx="2"
    />
  ),
  oval: <ellipse className="gi-pop" cx="10" cy="10" rx="7" ry="5.500" />,
  diamond: <path className="gi-pop" d="M10 3 17 10 10 17 3 10Z" />,
  letters: (
    <path
      className="gi-draw"
      pathLength={1}
      d="M4.500 6V4.500h11V6M10 4.500v11M8 15.500h4"
    />
  ),
  arrow: (
    <path
      className="gi-draw"
      pathLength={1}
      d="M4 16 15.500 4.500M9 4.500h6.500V11"
    />
  ),
  stacked: (
    <path d="M3.500 3.500V15A1.500 1.500 0 0 0 5 16.500h11.500M7.500 13v-2.500M7.500 8.500V7M13 13V9.500M13 7.500v-3" />
  ),
  bars: <path d="M3.500 3.500v13M6 5.500h9.500M6 10h6M6 14.500h3" />,
  trend: (
    <path
      className="gi-draw"
      pathLength={1}
      d="M3.500 14 8 9l3 2.500 5.500-6.500"
    />
  ),
  area: <path d="M3.500 13 8 8.500l3 2 5.500-5.500v11h-13Z" />,
  donut: (
    <>
      <circle cx="10" cy="10" r="6.800" />
      <circle className="gi-pop" cx="10" cy="10" r="2.800" />
      <path d="M10 3.200v4M12.500 11.500l3.300 2" />
    </>
  ),
  scatter: (
    <>
      <path d="M3.500 3.500V15A1.500 1.500 0 0 0 5 16.500h11.500" />
      {dot(8, 12)}
      {dot(11, 8)}
      {dot(14.5, 10.5)}
      {dot(14, 5)}
    </>
  ),
  pause: <path d="M7.25 5v10M12.75 5v10" />,
  slide: <rect x="3" y="5" width="14" height="10" rx="2" />,
  sum: (
    <path className="gi-draw" pathLength={1} d="M14.500 6V4h-9l5 6-5 6h9v-2" />
  ),
  agent: (
    <>
      <path className="gi-bounce" d="M10 2.8V6" />
      <rect x="3.5" y="6" width="13" height="9.500" rx="2.200" />
      <path className="gx-blink" d="M7.700 9.700v2M12.300 9.700v2" />
    </>
  ),
  phone: (
    <g className="gi-tilt">
      <rect x="5.500" y="2.500" width="9" height="15" rx="2" />
      <path d="M9 14.800h2" />
    </g>
  ),
  note: (
    <>
      <path d="M5 3.500h10A1.500 1.500 0 0 1 16.500 5v7L12 16.500H5A1.500 1.500 0 0 1 3.500 15V5A1.500 1.500 0 0 1 5 3.500ZM16.500 12h-3a1.500 1.500 0 0 0-1.500 1.500v3" />
      <path className="gi-text" d="M7 7.500h6M7 10.500h3.500" />
    </>
  ),
  memory: (
    <>
      <path d="M10 4.500v11" />
      <path
        className="gi-beat"
        d="M10 4.500A2.200 2.200 0 0 0 5.700 5.100a2.500 2.500 0 0 0-1.600 4.200A2.600 2.600 0 0 0 5 13.700a2.500 2.500 0 0 0 5 .8M10 4.500a2.200 2.200 0 0 1 4.300.6 2.500 2.500 0 0 1 1.600 4.200 2.600 2.600 0 0 1-.9 4.400 2.500 2.500 0 0 1-5 .8"
      />
    </>
  ),
  tasks: (
    <>
      <path className="gi-rise" d="m10 3 7 3.800-7 3.800-7-3.800Z" />
      <path d="m3 10.200 7 3.800 7-3.800" />
      <path className="gi-hills" d="m3 13.600 7 3.800 7-3.800" />
    </>
  ),
  activity: (
    <path
      className="gi-draw"
      pathLength={1}
      d="M3 10h3l2.500-6 3.500 12 2.500-6H17"
    />
  ),
  pull: (
    <>
      <circle cx="6" cy="5.250" r="1.750" />
      <circle cx="6" cy="14.750" r="1.750" />
      <circle className="gi-pop" cx="14" cy="14.750" r="1.750" />
      <path d="M6 7v6" />
      <path
        className="gi-nudge-back"
        d="M14 13V7.500a2 2 0 0 0-2-2H9.500m2-2-2 2 2 2"
      />
    </>
  ),
  atRight: (
    <>
      {frame}
      <path className="gi-nudge-back" d="M12 4.500v11" />
    </>
  ),
  atLeft: (
    <>
      {frame}
      <path className="gi-nudge" d="M8 4.500v11" />
    </>
  ),
  atTop: (
    <>
      {frame}
      <path className="gi-bounce" d="M3 9h14" />
    </>
  ),
  atBottom: (
    <>
      {frame}
      <path className="gi-bounce" d="M3 11h14" />
    </>
  ),
  computer: (
    <>
      <rect x="2.500" y="4" width="15" height="10" rx="1.800" />
      <path d="M7 17h6M10 14v3" />
      <path className="gi-text" d="M6 7.500h5M6 10.500h3" />
    </>
  ),
  cloud: (
    <path
      className="gx-float"
      d="M6 15.500a3.500 3.500 0 0 1-.4-6.980 4.500 4.500 0 0 1 8.700-.9A4 4 0 0 1 14 15.500Z"
    />
  ),
  server: (
    <>
      <rect x="3.500" y="3.500" width="13" height="5.500" rx="1.300" />
      <rect x="3.500" y="11" width="13" height="5.500" rx="1.300" />
      {dot(6.5, 6.25, "gi-rec")}
      {dot(6.5, 13.75, "gi-rec gx-late")}
    </>
  ),
  noFolder: (
    <>
      <path d="M7 4.500h.700l2 2H15A1.500 1.500 0 0 1 16.500 8v5.500M14 15.500H5A1.500 1.500 0 0 1 3.500 14V6" />
      <path className="gi-draw" pathLength={1} d="m3 3 14 14" />
    </>
  ),
  target: (
    <>
      <circle cx="10" cy="10" r="7" />
      <circle className="gi-pop" cx="10" cy="10" r="3.200" />
      {dot(10, 10)}
    </>
  ),
  plan: (
    <>
      <path d="M10 5.500h6M10 10.500h6M10 15.500h6" />
      <path className="gi-draw" pathLength={1} d="m4 5.500 1 1 1.800-2" />
      <path
        className="gi-draw gx-late"
        pathLength={1}
        d="m4 10.500 1 1 1.800-2"
      />
      <path
        className="gi-draw gx-later"
        pathLength={1}
        d="m4 15.500 1 1 1.800-2"
      />
    </>
  ),
  brush: (
    <path
      className="gi-draw"
      pathLength={1}
      d="M4 13.500c2-6 5-8.500 6-7.500s-2.500 5-1 6 3.500-3 4.700-2.300-.7 3 .4 3.800c.7.500 1.500 0 2.400-.8"
    />
  ),
  shield: (
    <>
      <path d="M10 2.800 16 5v4.500c0 3.800-2.500 6.500-6 7.700-3.500-1.200-6-3.900-6-7.700V5Z" />
      <path className="gi-rise" d="M10 7v3.500" />
      {dot(10, 13.1)}
    </>
  ),
  soundOff: (
    <>
      <path d="M3.500 8v4h2.700L10 15.200V4.800L6.200 8Z" />
      <path className="gi-spin" d="m13 8 4 4m0-4-4 4" />
    </>
  ),
  cursor: (
    <path
      className="gi-draw"
      pathLength={1}
      d="M4.500 4 16 8.600l-4.900 1.900L9.100 15.500Z"
    />
  ),
  voice: (
    <>
      <path className="gx-wave" d="M5 8.500v3" />
      <path className="gx-wave gx-wave-2" d="M8.300 5.500v9" />
      <path className="gx-wave gx-wave-3" d="M11.700 3.500v13" />
      <path className="gx-wave gx-wave-4" d="M15 7.500v5" />
    </>
  ),
  speed: (
    <>
      <path d="M4.600 14.800a7 7 0 1 1 10.800 0" />
      <path className="gx-needle" d="m10 11 3-3.500" />
      {dot(10, 11)}
    </>
  ),
  grip: (
    <>
      {dot(7.5, 5, "gi-dot", 1)}
      {dot(12.5, 5, "gi-dot", 1)}
      {dot(7.5, 10, "gi-dot gi-dot-2", 1)}
      {dot(12.5, 10, "gi-dot gi-dot-2", 1)}
      {dot(7.5, 15, "gi-dot gi-dot-3", 1)}
      {dot(12.5, 15, "gi-dot gi-dot-3", 1)}
    </>
  ),
  changes: (
    <>
      <rect x="3.500" y="3.500" width="13" height="13" rx="2" />
      <path className="gi-spin" d="M10 6v4.500M7.750 8.250h4.500" />
      <path className="gi-line" d="M7.750 13.250h4.500" />
    </>
  ),
  expand: (
    <>
      <path className="gi-nudge-diag" d="M11.500 4H16v4.500M16 4l-5 5" />
      <path className="gx-nudge-corner" d="M8.500 16H4v-4.500M4 16l5-5" />
    </>
  ),
  shrink: (
    <>
      <path
        className="gx-nudge-corner"
        d="M16 8.500h-4.500V4M11.500 8.500 16 4"
      />
      <path
        className="gi-nudge-diag"
        d="M4 11.500h4.500V16M8.500 11.500 4 16"
      />
    </>
  ),
  tree: (
    <>
      <path className="gi-line" d="M7.500 5.500H16" />
      <path className="gi-line gi-line-2" d="M10 10h6" />
      <path className="gi-line gi-line-3" d="M10 14.500h6" />
      <path d="M4 4.500v8.500a1.500 1.500 0 0 0 1.500 1.500H7M4 10h3" />
    </>
  ),
  filter: (
    <>
      <path className="gi-line" d="M3.500 6h13" />
      <path className="gi-line gi-line-2" d="M6 10h8" />
      <path className="gi-line gi-line-3" d="M8.500 14h3" />
    </>
  ),
  unread: (
    <>
      <path d="M10 4H5.500A1.500 1.500 0 0 0 4 5.500v9A1.500 1.500 0 0 0 5.500 16h9a1.500 1.500 0 0 0 1.500-1.500V10" />
      <circle className="gi-pop" cx="15" cy="5" r="2" />
    </>
  ),
  retry: (
    <path
      className="gx-turn"
      d="M15.800 10a5.800 5.800 0 1 1-1.700-4.100l1.700 1.700m0-3.600v3.600h-3.600"
    />
  ),
  undo: (
    <path
      className="gi-nudge-back"
      d="M7.500 4.500 4 8l3.500 3.500M4 8h7.500a4 4 0 0 1 0 8H8"
    />
  ),
  leave: (
    <>
      <path d="M8.500 3.500h-3a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" />
      <path
        className="gi-nudge"
        d="M8 10h8.500M13 6.500l3.500 3.500-3.500 3.500"
      />
    </>
  ),
  down: <path className="gx-dip" d="m6 8 4 4 4-4" />,
  chat: (
    <g className="gx-float">
      <path d="M4.500 3.500h11a2 2 0 0 1 2 2V12a2 2 0 0 1-2 2H9l-4 3v-3h-.5a2 2 0 0 1-2-2V5.500a2 2 0 0 1 2-2Z" />
      <path className="gi-text" d="M6.500 7.300h7M6.500 10.300h4" />
    </g>
  ),
  terminal: (
    <>
      <path className="gi-nudge" d="m4 6 4 4-4 4" />
      <path className="gx-blink" d="M10 14.500h6" />
    </>
  ),
  fork: (
    <>
      <path d="M3 10h3.500" />
      <path
        className="gi-nudge"
        d="M6.500 10c3 0 3.500-5 7-5H17m-2.200-2.200L17 5l-2.200 2.200"
      />
      <path
        className="gi-nudge gx-late"
        d="M6.500 10c3 0 3.500 5 7 5H17m-2.200-2.200L17 15l-2.200 2.200"
      />
    </>
  ),
  like: (
    <path
      className="gx-thumb-up"
      d="M7 9v7.500H4.500a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1ZM7 9l3-6.200c1.200 0 2 .9 2 2V7.500h3.300a1.500 1.500 0 0 1 1.500 1.700l-.8 5.800a1.700 1.700 0 0 1-1.700 1.500H7"
    />
  ),
  dislike: (
    <path
      className="gx-thumb-down"
      d="M13 11V3.500h2.500a1 1 0 0 1 1 1V10a1 1 0 0 1-1 1ZM13 11l-3 6.200c-1.200 0-2-.9-2-2V12.500H4.700a1.500 1.500 0 0 1-1.500-1.700l.8-5.800a1.700 1.700 0 0 1 1.700-1.500H13"
    />
  ),
  rate: (
    <>
      <g className="gx-still" transform="translate(-0.600 -0.200) scale(0.66)">
        <path
          className="gx-thumb-up"
          vectorEffect="non-scaling-stroke"
          d="M7 9v7.500H4.500a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1ZM7 9l3-6.200c1.200 0 2 .9 2 2V7.500h3.300a1.500 1.500 0 0 1 1.500 1.700l-.8 5.800a1.700 1.700 0 0 1-1.700 1.500H7"
        />
      </g>
      <g className="gx-still" transform="translate(7 6.400) scale(0.66)">
        <path
          className="gx-thumb-down"
          vectorEffect="non-scaling-stroke"
          d="M13 11V3.500h2.500a1 1 0 0 1 1 1V10a1 1 0 0 1-1 1ZM13 11l-3 6.200c-1.200 0-2-.9-2-2V12.500H4.700a1.500 1.500 0 0 1-1.500-1.700l.8-5.800a1.700 1.700 0 0 1 1.700-1.500H13"
        />
      </g>
    </>
  ),
  bookmark: (
    <path
      className="gi-bounce"
      d="M6 3.500h8a1 1 0 0 1 1 1v12l-5-3.500-5 3.500v-12a1 1 0 0 1 1-1Z"
    />
  ),
  section: (
    <>
      <path className="gi-line" d="M3.500 5h13" />
      <rect
        className="gi-rise"
        x="3.500"
        y="9"
        width="13"
        height="6.500"
        rx="1.200"
      />
    </>
  ),
  window: (
    <>
      <rect x="3.500" y="3.500" width="13" height="13" rx="2" />
      <path className="gi-line" d="M3.500 7.500h13" />
    </>
  ),
  aside: (
    <>
      <path d="M11.500 3.500H5a2 2 0 0 0-2 2v5a2 2 0 0 0 2 2h.5V15l2-1.700" />
      <path
        className="gi-pop"
        d="M10 8.500h5.500A1.500 1.500 0 0 1 17 10v3.500a1.500 1.500 0 0 1-1.500 1.500v2L13 15h-3a1.500 1.500 0 0 1-1.500-1.500V10A1.500 1.500 0 0 1 10 8.500Z"
      />
    </>
  ),
  stop: <rect className="gi-pop" x="6" y="6" width="8" height="8" rx="1.500" />,
  wrap: (
    <>
      <path d="M3.500 5h13M3.500 15h3" />
      <path
        className="gi-draw"
        pathLength={1}
        d="M3.500 10H14a2.500 2.500 0 0 1 0 5h-4"
      />
      <path className="gi-nudge-back" d="m12 13-2 2 2 2" />
    </>
  ),
  table: (
    <>
      <rect x="3.500" y="4" width="13" height="12" rx="1.600" />
      <path className="gi-line" d="M3.500 8.200h13" />
      <path className="gi-divider" d="M8.500 8.200V16" />
    </>
  ),
  doc: (
    <>
      <path d="M6 3h5.500L15 6.500V15.500A1.500 1.500 0 0 1 13.500 17h-7.500A1.500 1.500 0 0 1 4.500 15.500V4.500A1.500 1.500 0 0 1 6 3Z" />
      <path className="gi-text" d="M7.300 9h5M7.300 11.500h5M7.300 14h3" />
    </>
  ),
  slides: (
    <>
      <rect x="3" y="4" width="14" height="9.500" rx="1.600" />
      <path className="gi-rise" d="M7 9.500V11M10 7.500V11M13 6.500V11" />
      <path d="M7.500 16.500 10 13.500l2.500 3" />
    </>
  ),
  design: (
    <>
      <path d="M4 13.500 12.800 4.700a1.600 1.600 0 0 1 2.300 0l.2.200a1.600 1.600 0 0 1 0 2.300L6.500 16H4Z" />
      <path className="gi-line" d="M10.500 16H16" />
    </>
  ),
  chart: (
    <>
      <path d="M3.500 3.500v11.500a1.500 1.500 0 0 0 1.500 1.500h11.500" />
      <path
        className="gi-rise"
        d="M7.500 13V9.500M11 13V6.500M14.500 13V8.500"
      />
    </>
  ),
  board: (
    <>
      <rect x="3" y="3.500" width="6" height="5" rx="1.300" />
      <rect
        className="gi-pop"
        x="11"
        y="11.500"
        width="6"
        height="5"
        rx="1.300"
      />
      <path className="gi-line" d="M9 6h2.500A2.500 2.500 0 0 1 14 8.500v3" />
    </>
  ),
  cube: (
    <g className="gi-tilt">
      <path d="m10 3 6 3.400v7.200L10 17l-6-3.400V6.400Z" />
      <path d="M4.200 6.500 10 9.800l5.800-3.300M10 9.800V17" />
    </g>
  ),
  bold: (
    <path d="M6.500 4h4.200a2.900 2.900 0 0 1 0 5.800H6.500Zm0 5.800h4.900a3.100 3.100 0 0 1 0 6.200H6.500Z" />
  ),
  italic: <path d="M8.500 4h5M6.500 16h5M11.500 4l-3 12" />,
  underline: <path d="M6 4v5a4 4 0 0 0 8 0V4M5 16.500h10" />,
  strike: (
    <path d="M13.800 6.300C13.200 4.800 11.800 4 10 4 7.800 4 6.200 5.100 6.200 6.900c0 1.200.7 2 2 2.500M3.500 10h13M13.300 11.700c.4.500.6 1 .6 1.700 0 1.700-1.600 2.800-3.900 2.800-2.100 0-3.600-.9-4.100-2.500" />
  ),
  bullets: (
    <>
      <path className="gi-text" d="M8 5.500h8.500M8 10h8.500M8 14.500h8.500" />
      {dot(4.5, 5.5)}
      {dot(4.5, 10)}
      {dot(4.5, 14.5)}
    </>
  ),
  numbers: (
    <>
      <path className="gi-text" d="M9 5.500h7.500M9 10h7.500M9 14.500h7.500" />
      <path d="M4 4.300 5.200 3.500V7.200M3.900 12.900c.2-.8 2.200-.9 2.200.4 0 1-2.200 1.700-2.200 3h2.400" />
    </>
  ),
  checks: (
    <>
      <path className="gi-text" d="M10.500 6h6M10.500 14h6" />
      <path
        className="gi-pop"
        d="m3.500 6 1.500 1.500L8 4.500M3.500 14 5 15.500 8 12.500"
      />
    </>
  ),
  alignLeft: (
    <path
      className="gi-text"
      d="M3.500 5h13M3.500 8.500h8M3.500 12h13M3.500 15.500h8"
    />
  ),
  alignCenter: (
    <path
      className="gi-text"
      d="M3.500 5h13M6 8.500h8M3.500 12h13M6 15.500h8"
    />
  ),
  alignRight: (
    <path
      className="gi-text"
      d="M3.500 5h13M8.500 8.500h8M3.500 12h13M8.500 15.500h8"
    />
  ),
  formula: <path d="M14.500 5.500V4h-9l5 6-5 6h9v-1.500" />,
  page: (
    <>
      <path d="M5 3v3.500a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V3M5 17v-3.500a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1V17" />
      <path className="gi-line" d="M2.500 10h2M7 10h2M11 10h2M15.500 10h2" />
    </>
  ),
  redo: (
    <path
      className="gi-tilt"
      d="M12.500 4.500 16 8l-3.500 3.500M16 8H8.500a4 4 0 0 0 0 8H12"
    />
  ),
  quote: <path className="gi-text" d="M4 4v12M8 6h8.500M8 10h8.500M8 14h5" />,
  minus: <path className="gi-line" d="M4.500 10h11" />,
  bulb: (
    <>
      <path
        className="gi-beat"
        d="M7.500 13.500c0-1.500-2-2.500-2-5.200a4.500 4.500 0 0 1 9 0c0 2.700-2 3.700-2 5.200Z"
      />
      <path d="M8.300 16.500h3.400" />
    </>
  ),
  star: (
    <path
      className="gi-star"
      d="m10 3.500 2 4.200 4.500.6-3.300 3.200.8 4.500-4-2.200-4 2.200.8-4.500-3.300-3.200 4.500-.6Z"
    />
  ),
  warning: (
    <>
      <path d="m10 3.800 7 12.200H3Z" />
      <path className="gi-rise" d="M10 8.500V12" />
      {dot(10, 14)}
    </>
  ),
  danger: (
    <>
      <path d="M7.200 3.500h5.600l3.700 3.700v5.600l-3.700 3.700H7.200l-3.700-3.700V7.200Z" />
      <path className="gi-rise" d="M10 7v3.700" />
      {dot(10, 13.2)}
    </>
  ),
  attach: (
    <path
      className="gi-tilt"
      d="m15.800 9.300-6 6a3.700 3.700 0 0 1-5.200-5.200l6.300-6.300a2.500 2.500 0 0 1 3.500 3.500l-6.200 6.200a1.200 1.200 0 0 1-1.700-1.700l5.600-5.600"
    />
  ),
} satisfies Readonly<Record<string, ReactNode>>;

export type IconName = keyof typeof shared | keyof typeof own;

const isShared = (name: IconName): name is keyof typeof shared =>
  name in shared;

export function Icon({ name }: { name: IconName }) {
  return isShared(name) ? (
    <GenyxoIcon name={shared[name]} className="gx-icon" />
  ) : (
    <svg
      className="gi gx-icon"
      data-icon={name}
      viewBox="0 0 20 20"
      aria-hidden="true"
    >
      {own[name]}
    </svg>
  );
}
