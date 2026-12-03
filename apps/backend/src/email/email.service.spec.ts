import { Test, TestingModule } from "@nestjs/testing";
import { EmailService } from "./email.service";
import { MailerService } from "@nestjs-modules/mailer";
import { getQueueToken } from "@nestjs/bullmq";
import { EMAIL_JOBS, QUEUE_NAMES } from "../queues/queue.constants";

describe("EmailService", () => {
  let service: EmailService;
  let mockQueue: any;
  let mockMailer: any;

  beforeEach(async () => {
    mockQueue = {
      add: jest.fn().mockResolvedValue({ id: "job-123" }),
    };

    mockMailer = {
      sendMail: jest.fn().mockResolvedValue({ messageId: "email-123" }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EmailService,
        { provide: MailerService, useValue: mockMailer },
        { provide: getQueueToken(QUEUE_NAMES.EMAIL), useValue: mockQueue },
      ],
    }).compile();

    service = module.get<EmailService>(EmailService);
  });

  it("should be defined", () => {
    expect(service).toBeDefined();
  });

  it("should enqueue verification email when queue is available", async () => {
    await service.sendVerificationEmail("test@example.com", "tok123");

    expect(mockQueue.add).toHaveBeenCalledWith(
      EMAIL_JOBS.VERIFICATION,
      { email: "test@example.com", token: "tok123" },
      expect.objectContaining({ attempts: 3 }),
    );
    expect(mockMailer.sendMail).not.toHaveBeenCalled();
  });

  it("should enqueue support reply email when queue is available", async () => {
    await service.sendSupportReply(
      "test@example.com",
      "Bob",
      "Issue 1",
      "Fixed",
    );

    expect(mockQueue.add).toHaveBeenCalledWith(
      EMAIL_JOBS.SUPPORT_REPLY,
      {
        email: "test@example.com",
        userName: "Bob",
        ticketSubject: "Issue 1",
        adminReply: "Fixed",
      },
      expect.objectContaining({ attempts: 3 }),
    );
    expect(mockMailer.sendMail).not.toHaveBeenCalled();
  });

  it("should fallback to direct send if queue enqueue throws error", async () => {
    mockQueue.add.mockRejectedValue(new Error("Redis connection closed"));

    await service.sendVerificationEmail("test@example.com", "tok123");

    expect(mockMailer.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "test@example.com",
        subject: "Verify your Genyxo Email",
      }),
    );
  });

  it("waits for SMTP delivery without a persistent queue", async () => {
    let finish!: () => void;
    mockMailer.sendMail.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const directService = new EmailService(mockMailer);
    let completed = false;
    const delivery = directService
      .sendVerificationEmail("test@example.com", "token")
      .then(() => {
        completed = true;
      });
    await Promise.resolve();
    expect(mockMailer.sendMail).toHaveBeenCalled();
    expect(completed).toBe(false);
    finish();
    await delivery;
    expect(completed).toBe(true);
  });
  it("sends an escaped receipt with a link to it in the profile", async () => {
    process.env.FRONTEND_URL = "https://genyxo.example";
    await expect(
      service.sendPurchaseReceipt({
        email: "buyer@example.test",
        name: "<b>Eve</b>",
        orderId: 42,
        pack: "AI Explorer",
        credits: 2000,
        amount: 9.99,
        method: "crypto",
        paidAt: new Date("2026-12-03T10:00:00Z"),
      }),
    ).resolves.toBe(true);
    const mail = mockMailer.sendMail.mock.calls[0][0];
    expect(mail.subject).toBe("Your Genyxo receipt GX-000042");
    expect(mail.html).toContain("&lt;b&gt;Eve&lt;/b&gt;");
    expect(mail.html).not.toContain("<b>Eve</b>");
    expect(mail.html).toContain(
      "https://genyxo.example/profile?receipt=42#billing",
    );
    expect(mail.html).toContain("$9.99");
    expect(mail.text).toContain("Credits added: 2,000");
    delete process.env.FRONTEND_URL;
  });
});
