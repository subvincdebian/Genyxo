import { Parts } from "./parts.ts";
import { browserId } from "./tabs.ts";
import type { LinkState } from "./state.ts";

type Row = Record<string, unknown>;
type Work = Readonly<{
  ask: (what: string, tab: number | null, input: unknown) => Promise<unknown>;
  reply: (id: string, ok: boolean, value: unknown) => void;
  event: (to: string, name: string, payload: unknown) => void;
  changed: () => void;
  welcome: () => void;
}>;

const HOST = "com.genyxo.desktop";
const AGAIN = 30_000;
const REST = 45_000;
const renewed = "renewed";

const browserName = () =>
  navigator.userAgent.includes("Edg/") ? "Microsoft Edge" : "Google Chrome";

export class DesktopLink {
  state: LinkState = "waiting";
  private readonly work: Work;
  private port: chrome.runtime.Port | null = null;
  private tried = 0;
  private quiet = 0;

  constructor(work: Work) {
    this.work = work;
  }

  connect(now = false) {
    const time = Date.now();
    if (this.port || time < this.quiet) return;
    if (!now && time - this.tried < AGAIN) return;
    this.tried = time;
    const parts = new Parts();
    const port = chrome.runtime.connectNative(HOST);
    this.port = port;
    port.onMessage.addListener((message) => {
      const whole = parts.take(message as Row);
      if (whole) this.take(whole);
    });
    port.onDisconnect.addListener(() => {
      const why = chrome.runtime.lastError?.message ?? "";
      if (this.port === port) this.port = null;
      this.become(/not found|forbidden/i.test(why) ? "missing" : "away");
    });
  }

  start() {
    this.quiet = 0;
    this.connect(true);
    this.port?.postMessage({ kind: "start" });
  }

  send(message: Row): boolean {
    if (this.state !== "ready" || !this.port) return false;
    this.port.postMessage(message);
    return true;
  }

  event(event: Row) {
    this.send({ kind: "event", event });
  }

  private become(state: LinkState) {
    if (this.state === state) return;
    this.state = state;
    this.work.changed();
  }

  private take(message: Row) {
    switch (message.kind) {
      case "away":
        this.become("away");
        break;
      case "here":
        void browserId().then((browser) =>
          this.port?.postMessage({
            kind: "hello",
            browser,
            name: browserName(),
          }),
        );
        break;
      case "welcome":
        void this.renew(String(message.build)).then((leaving) => {
          if (leaving) return;
          this.become("ready");
          this.work.welcome();
        });
        break;
      case "rest":
        this.quiet = Date.now() + REST;
        this.port?.disconnect();
        this.port = null;
        this.become("away");
        break;
      case "reply":
        this.work.reply(String(message.id), message.ok === true, message.value);
        break;
      case "event":
        this.work.event(
          String(message.to),
          String(message.name),
          message.payload,
        );
        break;
      case "ask": {
        const { id } = message;
        const answer = (ok: boolean, value: unknown) =>
          this.port?.postMessage({ kind: "answer", id, ok, value: value ?? null });
        void this.work
          .ask(
            String(message.do),
            typeof message.tab === "number" ? message.tab : null,
            message.input,
          )
          .then(
            (value) => answer(true, value),
            (error: unknown) =>
              answer(false, typeof error === "string" ? error : "failed"),
          );
        break;
      }
    }
  }

  private async renew(build: string): Promise<boolean> {
    if (!build || build === __BUILD__) return false;
    const { [renewed]: before } = await chrome.storage.local.get(renewed);
    if (before === build) return false;
    await chrome.storage.local.set({ [renewed]: build });
    chrome.runtime.reload();
    return true;
  }
}
