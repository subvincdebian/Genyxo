import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import axios from "axios";
import type { Repository } from "typeorm";
import { AlertsService } from "../alerts/alerts.service";
import { ModelType, PricingService } from "../chat/pricing.service";
import { providerOf } from "../chat/routing/providers";
import { ServiceSetting } from "./daily.entity";
import {
  comparePrices,
  type OurModel,
  type PriceFinding,
  readCatalogue,
  URGENT,
} from "./price-watch";

const CATALOGUE = "https://openrouter.ai/api/v1/models";
const REPORT = "price-watch";
const WHOLE_LIST = 100;
const MONTH = 27.5 * 86_400_000;
const ANY_FREE = "openrouter/free";

interface PriceReport {
  checked: number;
  findings: PriceFinding[];
}

const keyOf = ({ kind, model }: PriceFinding) => `${kind} ${model}`;

@Injectable()
export class PriceWatch {
  constructor(
    @InjectRepository(ServiceSetting)
    private readonly settings: Repository<ServiceSetting>,
    private readonly pricing: PricingService,
    private readonly alerts: AlertsService,
  ) {}

  private ours(): OurModel[] {
    return this.pricing.listModels().flatMap(({ id, type }) => {
      const config = this.pricing.getModelConfig(id);
      return config &&
        type === ModelType.TEXT &&
        id !== ANY_FREE &&
        providerOf(id) === "openrouter"
        ? [{ id, ...config }]
        : [];
    });
  }

  async check(): Promise<number> {
    const { data } = await axios.get<unknown>(CATALOGUE, {
      timeout: 15_000,
      maxContentLength: 30_000_000,
      maxRedirects: 0,
    });
    const listed = readCatalogue(data);
    if (listed.length < WHOLE_LIST)
      throw new Error("The OpenRouter catalogue is not complete");
    const ours = this.ours();
    const findings = comparePrices(listed, ours);
    const before = await this.last();
    await this.settings.save({
      name: REPORT,
      value: { checked: ours.length, findings },
      updatedBy: null,
      updatedAt: new Date(),
    });
    const seen = new Set(before?.findings.map(keyOf));
    const urgent = findings.filter(
      (finding) => URGENT.has(finding.kind) && !seen.has(keyOf(finding)),
    );
    if (urgent.length)
      await this.alerts.alert({
        key: `price-watch:${urgent.map(keyOf).join(",")}`.slice(0, 200),
        severity: "warning",
        title: "Model prices changed on OpenRouter",
        details: Object.fromEntries(
          urgent.slice(0, 10).map(({ kind, model }) => [model, kind]),
        ),
      });
    return findings.length;
  }

  async monthly(): Promise<number> {
    const report = await this.last();
    return report && Date.now() - new Date(report.at).getTime() < MONTH
      ? report.findings.length
      : this.check();
  }

  async last() {
    const saved = await this.settings.findOne({ where: { name: REPORT } });
    if (!saved) return null;
    const { checked, findings } = saved.value as unknown as PriceReport;
    return { at: saved.updatedAt, checked, findings };
  }

  async urgent(): Promise<number> {
    const report = await this.last();
    return new Set(
      report?.findings
        .filter(({ kind }) => URGENT.has(kind))
        .map(({ model }) => model),
    ).size;
  }
}
