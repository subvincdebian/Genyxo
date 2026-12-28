import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { Injectable, Optional } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { fal } from "@fal-ai/client";
import { CircuitBreakerService } from "../common/resilience/circuit-breaker.service";
import { RedisCacheService } from "../common/redis-cache.service";
import { CIRCUIT_BREAKER_NAMES } from "../common/resilience/circuit-breaker.constants";

@Injectable()
export class FalService {
  constructor(
    private configService: ConfigService,
    @Optional() private readonly circuitBreakerService?: CircuitBreakerService,
    @Optional() private readonly cache?: RedisCacheService,
  ) {
    process.env.FAL_KEY = this.configService.get("FAL_KEY");
  }

  async triggerVideoGeneration(prompt: string, model: string) {
    const job = randomUUID();
    const webhookUrl = `${this.configService.get("SITE_URL")}/chat/webhook/video?job=${job}&proof=${this.proof(job)}`;

    const executeCall = () =>
      fal.queue.submit(`fal-ai/${model}`, {
        input: { prompt },
        webhookUrl: webhookUrl,
      });

    const result: any = this.circuitBreakerService
      ? await this.circuitBreakerService.execute(
          CIRCUIT_BREAKER_NAMES.FAL_AI,
          executeCall,
        )
      : await executeCall();

    await this.cache?.set(`fal-job:${job}`, result.request_id, 24 * 60 * 60);
    return result.request_id;
  }

  private proof(job: string) {
    const secret = this.configService.get<string>("WEBHOOK_SECRET");
    if (!secret) throw new Error("WEBHOOK_SECRET is not set");
    return createHmac("sha256", secret).update(`fal:${job}`).digest("hex");
  }

  async isAnswerTo(job: unknown, proof: unknown, requestId: string) {
    if (typeof job !== "string" || typeof proof !== "string") return false;
    if (!this.configService.get("WEBHOOK_SECRET")) return false;
    const supplied = Buffer.from(proof);
    const expected = Buffer.from(this.proof(job));
    if (
      supplied.length !== expected.length ||
      !timingSafeEqual(supplied, expected)
    )
      return false;
    const known = await this.cache?.get<string>(`fal-job:${job}`);
    return !known || known === requestId;
  }
}
