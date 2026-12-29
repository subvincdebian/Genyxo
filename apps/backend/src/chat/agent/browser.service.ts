import { Injectable, Logger, OnModuleInit, Optional } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { IntegrationToolsService } from "../../integrations/integration-tools.service";

export interface PageSnapshot {
  url: string;
  title: string;
  text: string;
  items: {
    ref: string;
    kind: string;
    label: string;
    value?: string;
    href?: string;
    options?: string[];
  }[];
}

/**
 * Client for the agent browser (apps/browser): one Chromium session per chat.
 * It also registers the browser with the plugin confirmations, so a click
 * the user confirmed on a card is carried out in the same session.
 */
@Injectable()
export class BrowserService implements OnModuleInit {
  private readonly logger = new Logger(BrowserService.name);

  constructor(
    private readonly config: ConfigService,
    @Optional() private readonly integrationTools?: IntegrationToolsService,
  ) {}

  onModuleInit() {
    this.integrationTools?.registerBuiltin(
      "browser",
      "Browser",
      async (userId, tool, args) => {
        const session = String(args.session || "");
        if (!new RegExp(`^u${userId}-c\\d+$`).test(session)) {
          throw new Error("Invalid browser session for this user");
        }
        if (tool === "browser_click")
          return this.call(session, "click", {
            ref: args.ref,
            confirmToken: args.confirmToken,
          });
        if (tool !== "browser_type") throw new Error("Unknown browser action");
        const done = await this.call(session, "type", {
          ref: args.ref,
          text: args.text,
          site: args.site,
        });
        if (this.typed.size > 5_000) this.typed.clear();
        this.typed.add(`${session} ${String(args.site)}`);
        return done;
      },
    );
  }

  private readonly typed = new Set<string>();
  typedOn(session: string, site: string) {
    return this.typed.has(`${session} ${site}`);
  }

  private get url() {
    return (this.config.get<string>("BROWSER_URL") || "").replace(/\/$/, "");
  }

  get available() {
    return Boolean(this.url && this.config.get<string>("BROWSER_TOKEN"));
  }

  /** One browser session per user and chat. */
  sessionKey(userId: number, conversationId: number) {
    return `u${userId}-c${conversationId}`;
  }

  async call<T = any>(
    session: string,
    action: string,
    body: Record<string, unknown> = {},
  ): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`${this.url}/session/${session}/${action}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-User-Id": /^u(\d+)-/.exec(session)?.[1] ?? "",
          Authorization: `Bearer ${this.config.get<string>("BROWSER_TOKEN")}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(60_000),
      });
    } catch (error) {
      this.logger.warn(
        `Agent browser unreachable: ${(error as Error).message}`,
      );
      throw new Error("The browser is not reachable right now");
    }
    const data = (await response.json().catch(() => ({}))) as T & {
      error?: string;
    };
    if (!response.ok)
      throw new Error(data.error || `The browser answered ${response.status}`);
    return data;
  }
}
