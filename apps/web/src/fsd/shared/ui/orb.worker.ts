// Renders the orb off the main thread: WebGL context creation, shader
// compilation and every frame happen here, so the page never waits on the GPU.
import { createOrbRenderer, type OrbInput, type OrbRenderer } from "./orb-renderer";

type Message =
  | { type: "init"; canvas: OffscreenCanvas; pixels: number; reduced: boolean; input: OrbInput }
  | { type: "update"; input: OrbInput }
  | { type: "running"; running: boolean }
  | { type: "dispose" };

const scope = self as unknown as { onmessage: ((event: MessageEvent<Message>) => void) | null; postMessage(message: string): void; close(): void };
let renderer: OrbRenderer | null = null;

scope.onmessage = ({ data }) => {
  if (data.type === "init") {
    renderer = createOrbRenderer(data.canvas, data.pixels, data.reduced, data.input, () => scope.postMessage("ready"));
    if (!renderer) scope.postMessage("unsupported");
  } else if (data.type === "update") renderer?.update(data.input);
  else if (data.type === "running") renderer?.setRunning(data.running);
  else { renderer?.dispose(); renderer = null; scope.close(); }
};
