import { Test, TestingModule } from "@nestjs/testing";
import { UnauthorizedException } from "@nestjs/common";
import { PaymentController } from "./payment.controller";

import { PaymentService } from "./payment.service";
import { PaymentReconciliationService } from "./payment-reconciliation.service";
import { IdempotencyInterceptor } from "../common/interceptors/idempotency.interceptor";

describe("PaymentController", () => {
  let controller: PaymentController;
  const reconciliation = { run: jest.fn() };
  const original = process.env.CRON_SECRET;

  beforeEach(async () => {
    jest.clearAllMocks();
    reconciliation.run.mockResolvedValue({ ran: true, checked: 0 });
    const module: TestingModule = await Test.createTestingModule({
      controllers: [PaymentController],
      providers: [
        { provide: PaymentService, useValue: {} },
        { provide: PaymentReconciliationService, useValue: reconciliation },
      ],
    })
      .overrideInterceptor(IdempotencyInterceptor)
      .useValue({ intercept: (_ctx: any, next: any) => next.handle() })
      .compile();

    controller = module.get<PaymentController>(PaymentController);
  });

  afterEach(() => {
    if (original === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = original;
  });

  it("should be defined", () => {
    expect(controller).toBeDefined();
  });

  it("runs reconciliation only for the cron secret", async () => {
    process.env.CRON_SECRET = "cron-secret-for-tests-0001";
    await expect(controller.reconcile()).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(
      controller.reconcile("Bearer wrong-secret-for-tests-01"),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(reconciliation.run).not.toHaveBeenCalled();
    await expect(
      controller.reconcile("Bearer cron-secret-for-tests-0001"),
    ).resolves.toEqual({ ran: true, checked: 0 });
    expect(reconciliation.run).toHaveBeenCalledWith("cron");
  });

  it("keeps the cron route closed while no secret is configured", async () => {
    delete process.env.CRON_SECRET;
    await expect(controller.reconcile("Bearer ")).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(reconciliation.run).not.toHaveBeenCalled();
  });
});
