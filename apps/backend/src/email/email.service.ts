import { Injectable, Logger, Optional } from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import { Queue } from "bullmq";
import { MailerService } from "@nestjs-modules/mailer";
import { frontendUrl } from "../common/frontend-url";
import { EMAIL_JOBS, QUEUE_NAMES } from "../queues/queue.constants";

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);

  constructor(
    private readonly mailerService: MailerService,
    @Optional()
    @InjectQueue(QUEUE_NAMES.EMAIL)
    private readonly emailQueue?: Queue,
  ) {}

  async sendVerificationEmail(email: string, token: string): Promise<void> {
    if (this.emailQueue) {
      try {
        await this.emailQueue.add(
          EMAIL_JOBS.VERIFICATION,
          { email, token },
          {
            attempts: 3,
            backoff: { type: "exponential", delay: 2000 },
            removeOnComplete: true,
            removeOnFail: { age: 1800, count: 100 },
          },
        );
        this.logger.log(`Verification email job enqueued for ${email}`);
        return;
      } catch {
        this.logger.warn(
          "Failed to enqueue verification email; falling back to direct send",
        );
      }
    }

    // Direct synchronous fallback (used in test mode or when Redis queue is offline)
    await this.sendVerificationEmailDirect(email, token);
  }

  public async sendVerificationEmailDirect(
    email: string,
    token: string,
  ): Promise<void> {
    const target = frontendUrl("/auth/verify");
    target.searchParams.set("token", token);
    const url = target.href;

    try {
      await this.mailerService.sendMail({
        to: email,
        subject: "Verify your Genyxo Email",
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #eee; border-radius: 10px;">
            <h2 style="color: #10e6cc; text-align: center;">Welcome to Genyxo!</h2>
            <p>Hi there,</p>
            <p>Thank you for registering. Please click the button below to verify your email address and activate your account:</p>
            <div style="text-align: center; margin: 30px 0;">
                <a href="${url}" style="background-color: #10e6cc; color: #000; padding: 12px 24px; text-decoration: none; border-radius: 5px; font-weight: bold;">Verify Email</a>
            </div>
            <p style="color: #888; font-size: 12px;">If you did not create an account, please ignore this email.</p>
          </div>
        `,
      });
      this.logger.log(`Verification email sent directly to ${email}`);
    } catch {
      this.logger.error("Error sending verification email");
      throw new Error("Verification email could not be sent");
    }
  }

  async sendPasswordResetEmail(email: string, token: string): Promise<void> {
    const target = frontendUrl("/sign-in");
    target.searchParams.set("mode", "reset");
    target.searchParams.set("token", token);
    await this.mailerService.sendMail({
      to: email,
      subject: "Reset your Genyxo password",
      html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:32px;color:#12231d"><h1>Reset your password</h1><p>Use this link to choose a new password. It expires in 30 minutes.</p><p><a href="${target.href}" style="display:inline-block;padding:14px 24px;background:#123d32;color:#fff;text-decoration:none;border-radius:8px">Choose a new password</a></p><p>If you did not request this, you can ignore this email.</p></div>`,
    });
  }

  async sendSignInCode(email: string, code: string): Promise<void> {
    await this.sendNotificationEmail({
      email,
      title: "Your sign-in code",
      message: `${code} is your Genyxo sign-in code. It works for 10 minutes. If you did not try to sign in, change your password.`,
      link: "/profile#security",
      action: "Review security",
    });
  }

  async sendOwnerCode(email: string, code: string): Promise<void> {
    await this.sendNotificationEmail({
      email,
      title: "Confirm it is you",
      message: `${code} is the code to save a copy of your data or delete your Genyxo account. It works for 10 minutes. If you did not ask for it, sign out on all devices.`,
      link: "/profile#security",
      action: "Review security",
    });
  }

  async sendAccountExists(email: string): Promise<void> {
    await this.sendNotificationEmail({
      email,
      title: "You already have an account",
      message:
        "Someone tried to create a Genyxo account with this address. You already have one: sign in, or reset your password if you forgot it. If it was not you, ignore this email.",
      link: "/sign-in",
      action: "Sign in",
    });
  }

  /** A generic account notification email (scheduled tasks, billing, security). */
  async sendNotificationEmail(input: {
    email: string;
    name?: string | null;
    title: string;
    message: string;
    link?: string;
    action?: string;
  }): Promise<void> {
    const rawLink = input.link || "/notifications";
    const safeLink =
      rawLink.startsWith("/") && !rawLink.startsWith("//")
        ? rawLink
        : "/notifications";
    const target = frontendUrl(safeLink);
    const settings = frontendUrl("/profile");
    settings.hash = "notifications";
    const name = this.escapeHtml(input.name || "there");
    const safeTargetHref = this.escapeHtml(target.href);
    const safeSettingsHref = this.escapeHtml(settings.href);
    try {
      await this.mailerService.sendMail({
        to: input.email,
        subject: input.title,
        html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:32px;color:#12231d"><p style="margin:0 0 24px;font-weight:700;font-size:18px">Genyxo</p><h1 style="font-size:22px;margin:0 0 12px">${this.escapeHtml(input.title)}</h1><p style="margin:0 0 8px">Hi ${name},</p><p style="margin:0 0 24px;line-height:1.6;white-space:pre-wrap">${this.escapeHtml(input.message)}</p><p style="margin:0 0 32px"><a href="${safeTargetHref}" style="display:inline-block;padding:14px 24px;background:#123d32;color:#fff;text-decoration:none;border-radius:8px">${this.escapeHtml(input.action || "Open Genyxo")}</a></p><p style="font-size:12px;color:#6b7a75;margin:0">You receive this email because of your notification settings. <a href="${safeSettingsHref}" style="color:#6b7a75">Manage notifications</a></p></div>`,
      });
    } catch {
      this.logger.error("Error sending notification email");
    }
  }

  /**
   * Transactional receipt for a credited purchase. It is sent whatever the
   * notification settings say, like any payment receipt.
   */
  async sendPurchaseReceipt(input: {
    email: string;
    name?: string | null;
    orderId: number;
    pack: string;
    credits: number;
    amount: number;
    method: "crypto" | "card";
    paidAt: Date;
    /** Tax invoice of this payment; its PDF is attached when it rendered. */
    invoice?: { number: string; pdf: Buffer | null } | null;
  }): Promise<boolean> {
    const reference = `GX-${String(input.orderId).padStart(6, "0")}`;
    const receipt = frontendUrl(`/profile?receipt=${input.orderId}`);
    receipt.hash = "billing";
    const refunds = frontendUrl("/policies/refund-policy");
    const support = frontendUrl("/support");
    const amount = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
    }).format(input.amount);
    const credits = new Intl.NumberFormat("en-US").format(input.credits);
    const date = new Intl.DateTimeFormat("en-US", {
      dateStyle: "long",
      timeStyle: "short",
      timeZone: "UTC",
    }).format(input.paidAt);
    const method =
      input.method === "card"
        ? "Card (via NOWPayments)"
        : "Cryptocurrency (NOWPayments)";
    const name = this.escapeHtml(input.name || "there");
    const rows: [string, string][] = [
      ["Receipt number", reference],
      ...(input.invoice
        ? ([["Invoice number", input.invoice.number]] as [string, string][])
        : []),
      ["Date", `${date} UTC`],
      ["Credit pack", input.pack],
      ["Credits added", credits],
      ["Payment method", method],
    ];
    const row = ([label, value]: [string, string]) =>
      `<tr><td style="padding:10px 0;color:#5d6d67;font-size:14px;border-bottom:1px solid #e6eeea">${this.escapeHtml(label)}</td><td style="padding:10px 0;text-align:right;font-size:14px;color:#12231d;border-bottom:1px solid #e6eeea">${this.escapeHtml(value)}</td></tr>`;
    const html = `<!doctype html><html><body style="margin:0;background:#f3f7f5"><div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:auto;padding:32px 20px;color:#12231d">
<p style="margin:0 0 20px;font-weight:700;font-size:18px">Genyxo</p>
<div style="background:#ffffff;border-radius:16px;padding:28px;border:1px solid #e1ebe6">
<p style="margin:0 0 4px;font-size:13px;color:#5d6d67">Receipt ${this.escapeHtml(reference)}</p>
<h1 style="font-size:22px;margin:0 0 16px">Thanks for your purchase</h1>
<p style="margin:0 0 20px;line-height:1.6">Hi ${name}, your payment went through and ${this.escapeHtml(credits)} credits are now in your balance.</p>
<table role="presentation" style="width:100%;border-collapse:collapse">${rows.map(row).join("")}
<tr><td style="padding:14px 0 0;font-weight:700;font-size:15px">Amount paid</td><td style="padding:14px 0 0;text-align:right;font-weight:700;font-size:18px">${this.escapeHtml(amount)}</td></tr></table>
<p style="margin:24px 0 0"><a href="${receipt.href}" style="display:inline-block;padding:13px 22px;background:#123d32;color:#fff;text-decoration:none;border-radius:999px;font-weight:600">View receipt</a></p>
</div>
<p style="font-size:12px;line-height:1.6;color:#6b7a75;margin:20px 4px 0">Keep this email for your records. Credits are a one-time purchase; see the <a href="${refunds.href}" style="color:#6b7a75">Refund Policy</a>.${input.invoice?.pdf ? " Your invoice is attached as a PDF." : ""} Questions about this payment? <a href="${support.href}" style="color:#6b7a75">Contact support</a> and quote ${this.escapeHtml(reference)}.</p>
</div></body></html>`;
    const text = [
      `Genyxo receipt ${reference}`,
      "",
      `Hi ${input.name || "there"}, your payment went through and ${credits} credits are now in your balance.`,
      "",
      ...rows.map(([label, value]) => `${label}: ${value}`),
      `Amount paid: ${amount}`,
      "",
      `View receipt: ${receipt.href}`,
      ...(input.invoice?.pdf ? ["Your invoice is attached as a PDF."] : []),
      `Refund Policy: ${refunds.href}`,
      `Support: ${support.href}`,
    ].join("\n");
    try {
      await this.mailerService.sendMail({
        to: input.email,
        subject: `Your Genyxo receipt ${reference}`,
        html,
        text,
        ...(input.invoice?.pdf
          ? {
              attachments: [
                {
                  filename: `Genyxo-invoice-${input.invoice.number}.pdf`,
                  content: input.invoice.pdf,
                  contentType: "application/pdf",
                },
              ],
            }
          : {}),
      });
      return true;
    } catch {
      this.logger.error(`Receipt ${reference} could not be sent`);
      return false;
    }
  }

  async sendSupportReply(
    email: string,
    userName: string,
    ticketSubject: string,
    adminReply: string,
  ): Promise<void> {
    if (this.emailQueue) {
      try {
        await this.emailQueue.add(
          EMAIL_JOBS.SUPPORT_REPLY,
          {
            email,
            userName,
            ticketSubject,
            adminReply,
          },
          {
            attempts: 3,
            backoff: { type: "exponential", delay: 2000 },
            removeOnComplete: true,
            removeOnFail: { age: 1800, count: 100 },
          },
        );
        this.logger.log(`Support reply email job enqueued for ${email}`);
        return;
      } catch {
        this.logger.warn(
          "Failed to enqueue support reply email; falling back to direct send",
        );
      }
    }

    // Direct synchronous fallback
    await this.sendSupportReplyDirect(
      email,
      userName,
      ticketSubject,
      adminReply,
    );
  }

  public async sendSupportReplyDirect(
    email: string,
    userName: string,
    ticketSubject: string,
    adminReply: string,
  ): Promise<void> {
    const safeName = this.escapeHtml(userName);
    const safeSubject = this.escapeHtml(ticketSubject);
    const safeReply = this.escapeHtml(adminReply);

    try {
      await this.mailerService.sendMail({
        to: email,
        subject: `Reply to your ticket: ${ticketSubject}`,
        html: `
          <div style="font-family: Arial, sans-serif; color: #333;">
            <h2 style="color: #10e6cc;">Support Update</h2>
            <p>Hi <strong>${safeName}</strong>,</p>
            <p>The support team has replied to your ticket "<strong>${safeSubject}</strong>".</p>
            <hr style="border: 0; border-top: 1px solid #eee;">
            <p><strong>Admin Reply:</strong></p>
            <blockquote style="background: #f9f9f9; padding: 10px; border-left: 4px solid #10e6cc; white-space: pre-wrap;">
              ${safeReply}
            </blockquote>
            <hr style="border: 0; border-top: 1px solid #eee;">
            <p style="font-size: 12px; color: #888;">Genyxo Team</p>
          </div>
        `,
      });
      this.logger.log(`Support reply email sent directly to ${email}`);
    } catch {
      this.logger.error("Error sending support reply email");
    }
  }

  private escapeHtml(str: string): string {
    if (!str) return "";
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }
}
