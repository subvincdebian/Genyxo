import { Test, TestingModule } from "@nestjs/testing";
import { MetricsController } from "./metrics.controller";
import { MetricsService } from "./metrics.service";

describe("MetricsController", () => {
  let controller: MetricsController;
  let service: MetricsService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MetricsController],
      providers: [MetricsService],
    }).compile();

    controller = module.get<MetricsController>(MetricsController);
    service = module.get<MetricsService>(MetricsService);
  });

  it("should be defined", () => {
    expect(controller).toBeDefined();
    expect(service).toBeDefined();
  });

  it("answers only to the scrape token", async () => {
    const before = process.env.METRICS_SCRAPE_TOKEN;
    try {
      delete process.env.METRICS_SCRAPE_TOKEN;
      await expect(
        controller.getMetrics({
          raw: { socket: { remoteAddress: "127.0.0.1" } },
        }),
      ).rejects.toThrow("Not Found");
      process.env.METRICS_SCRAPE_TOKEN = "scrape";
      expect(
        await controller.getMetrics({
          headers: { authorization: "Bearer scrape" },
        }),
      ).toContain("genyxo_");
    } finally {
      if (before === undefined) delete process.env.METRICS_SCRAPE_TOKEN;
      else process.env.METRICS_SCRAPE_TOKEN = before;
    }
  });
});
