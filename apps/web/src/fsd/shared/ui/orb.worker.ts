// Renders the orb off the main thread: WebGL context creation, shader
// compilation and every frame happen here, so the page never waits on the GPU.
import { createOrbRenderer, type OrbInput, type OrbRenderer } from "./orb-renderer";

type Message =
  | { type: "init"; canvas: OffscreenCanvas; pixels: number; reduced: boolean; input: OrbInput }
  | { type: "update"; input: OrbInput }
  | { type: "running"; running: boolean }
  | { type: "dispose" };

const scope = self as unknown as { onmessage: ((event: MessageEvent<Message>) => void) | null; postMessage(message: string): void; close(): void; location: { origin: string } };
let renderer: OrbRenderer | null = null;

scope.onmessage = (event) => {
  // A dedicated worker only hears the page that created it, whose messages
  // carry an empty origin; refuse anything else and anything malformed.
  if (event.origin !== "" && event.origin !== scope.location.origin) return;
  const data = event.data;
  if (!data || typeof data !== "object" || typeof data.type !== "string") return;
  if (data.type === "init") {
    if (!(data.canvas instanceof OffscreenCanvas) || !Number.isFinite(data.pixels) || data.pixels <= 0 || data.pixels > 1024) return;
    renderer = createOrbRenderer(data.canvas, data.pixels, data.reduced, data.input, () => scope.postMessage("ready"));
    if (!renderer) scope.postMessage("unsupported");
  } else if (data.type === "update") renderer?.update(data.input);
  else if (data.type === "running") renderer?.setRunning(data.running);
  else if (data.type === "dispose") { renderer?.dispose(); renderer = null; scope.close(); }
};
