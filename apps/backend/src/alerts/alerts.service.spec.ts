import { Logger } from "@nestjs/common";
import axios from "axios";
import * as Sentry from "@sentry/node";
import { AlertsService } from "./alerts.service";

jest.mock("@sentry/node", () => ({ captureMessage: jest.fn() }));

describe("AlertsService", () => {
  const env: Record<string, string | undefined> = {};
  const config = { get: jest.fn((key: string) => env[key]) };
  const mailer = { sendMail: jest.fn() };
  const originalDsn = process.env.SENTRY_DSN;
  let post: jest.SpyInstance;

  const make = (redis?: unknown) =>
    new AlertsService(config as never, mailer as never, redis as never);

  beforeEach(() => {
    jest.clearAllMocks();
    for (const key of Object.keys(env)) delete env[key];
    delete process.env.SENTRY_DSN;
    post = jest.spyOn(axios, "post").mockResolvedValue({ data: { ok: true } });
    jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
  });
  afterAll(() => {
    if (originalDsn === undefined) delete process.env.SENTRY_DSN;
    else process.env.SENTRY_DSN = originalDsn;
  });

  it("only logs while no channel is configured", async () => {
    const result = await make().alert({
      key: "k",
      severity: "warning",
      title: "Hello",
    });
    expect(result).toEqual(
      expect.objectContaining({
        sent: false,
        suppressed: false,
        channels: { telegram: "off", email: "off", sentry: "off" },
      }),
    );
    expect(post).not.toHaveBeenCalled();
    expect(mailer.sendMail).not.toHaveBeenCalled();
  });

  it("sends to Telegram, email and Sentry with escaped details", async () => {
    env.ALERT_TELEGRAM_BOT_TOKEN = "123:abc";
    env.ALERT_TELEGRAM_CHAT_ID = "-100200";
    env.ALERT_EMAIL = "ops@example.test";
    process.env.SENTRY_DSN = "https://key@sentry.example.test/1";
    const result = await make().alert({
      key: "gateway",
      severity: "critical",
      title: "Gateway <down>",
      details: { order: 21, reason: "<script>x</script>" },
    });
    expect(result.channels).toEqual({
      telegram: "sent",
      email: "sent",
      sentry: "sent",
    });
    const [url, body] = post.mock.calls[0];
    expect(url).toBe("https://api.telegram.org/bot123:abc/sendMessage");
    expect(body.chat_id).toBe("-100200");
    expect(body.text).toContain("🔴 <b>Gateway &lt;down&gt;</b>");
    expect(body.text).toContain("&lt;script&gt;x&lt;/script&gt;");
    expect(body.text).not.toContain("<script>");
    const mail = mailer.sendMail.mock.calls[0][0];
    expect(mail.to).toBe("ops@example.test");
    expect(mail.subject).toBe("[Genyxo critical] Gateway <down>");
    expect(mail.html).not.toContain("<script>");
    expect(Sentry.captureMessage).toHaveBeenCalledWith(
      "Gateway <down>",
      expect.objectContaining({ level: "error", tags: { alert: "gateway" } }),
    );
  });

  it("folds repeats within the window and reports how many it folded", async () => {
    env.ALERT_TELEGRAM_BOT_TOKEN = "123:abc";
    env.ALERT_TELEGRAM_CHAT_ID = "-100200";
    const service = make();
    const first = await service.alert({
      key: "bad-sig",
      severity: "warning",
      title: "Bad",
      windowMinutes: 1,
    });
    const second = await service.alert({
      key: "bad-sig",
      severity: "warning",
      title: "Bad",
      windowMinutes: 1,
    });
    const third = await service.alert({
      key: "bad-sig",
      severity: "warning",
      title: "Bad",
      windowMinutes: 1,
    });
    expect([first.sent, second.suppressed, third.suppressed]).toEqual([
      true,
      true,
      true,
    ]);
    expect(post).toHaveBeenCalledTimes(1);

    jest.useFakeTimers({ now: Date.now() + 2 * 60_000 });
    await service.alert({
      key: "bad-sig",
      severity: "warning",
      title: "Bad",
      windowMinutes: 1,
    });
    jest.useRealTimers();
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1][1].text).toContain(
      "similar since last alert:</b> 2",
    );
  });

  it("uses Redis to fold repeats across instances", async () => {
    env.ALERT_TELEGRAM_BOT_TOKEN = "123:abc";
    env.ALERT_TELEGRAM_CHAT_ID = "-100200";
    const multi = { incr: jest.fn(), pexpire: jest.fn(), exec: jest.fn() };
    multi.incr.mockReturnValue(multi);
    multi.pexpire.mockReturnValue(multi);
    const client = {
      set: jest.fn().mockResolvedValueOnce("OK").mockResolvedValueOnce(null),
      getdel: jest.fn().mockResolvedValue("4"),
      multi: jest.fn(() => multi),
    };
    const service = make({ getOrThrow: () => client });
    await service.alert({
      key: "ipn missed:21",
      severity: "warning",
      title: "Missed",
    });
    await service.alert({
      key: "ipn missed:21",
      severity: "warning",
      title: "Missed",
    });
    expect(client.set).toHaveBeenCalledWith(
      "alert:ipn_missed:21",
      "1",
      "PX",
      15 * 60_000,
      "NX",
    );
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][1].text).toContain(
      "similar since last alert:</b> 4",
    );
    expect(multi.incr).toHaveBeenCalledWith("alert:ipn_missed:21:folded");
  });

  it("never throws when a channel fails", async () => {
    env.ALERT_TELEGRAM_BOT_TOKEN = "123:abc";
    env.ALERT_TELEGRAM_CHAT_ID = "-100200";
    env.ALERT_EMAIL = "ops@example.test";
    post.mockRejectedValue(new Error("network"));
    mailer.sendMail.mockResolvedValue({});
    const result = await make().alert({
      key: "k2",
      severity: "warning",
      title: "Hi",
    });
    expect(result.channels).toEqual({
      telegram: "failed",
      email: "sent",
      sentry: "off",
    });
    expect(result.sent).toBe(true);
  });
});
