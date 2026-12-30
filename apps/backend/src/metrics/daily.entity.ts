import { Column, Entity, Index, PrimaryColumn } from "typeorm";

export const SURFACES = ["web", "desktop", "api"] as const;
export type Surface = (typeof SURFACES)[number];

@Entity("activity_daily")
@Index("IDX_activity_daily_user", ["userId", "day"])
export class ActivityDaily {
  @PrimaryColumn({ type: "date" }) day!: string;
  @PrimaryColumn({ type: "int" }) userId!: number;
  @PrimaryColumn({ type: "varchar", length: 10 }) surface!: Surface;
}

@Entity("metrics_daily")
export class MetricDaily {
  @PrimaryColumn({ type: "date" }) day!: string;
  @PrimaryColumn({ name: "metric", type: "varchar", length: 40 }) key!: string;
  @PrimaryColumn({ type: "varchar", length: 150 }) dimension!: string;
  @Column({ type: "decimal", precision: 20, scale: 4, default: 0 })
  value!: number;
}

@Entity("ai_usage_daily")
export class AiUsageDaily {
  @PrimaryColumn({ type: "date" }) day!: string;
  @PrimaryColumn({ type: "varchar", length: 150 }) model!: string;
  @PrimaryColumn({ type: "varchar", length: 10 }) kind!: string;
  @Column({ type: "int", default: 0 }) answers!: number;
  @Column({ type: "int", default: 0 }) errors!: number;
  @Column({ type: "bigint", default: 0 }) inputTokens!: number;
  @Column({ type: "bigint", default: 0 }) outputTokens!: number;
  @Column({ type: "bigint", default: 0 }) firstTokenMs!: number;
  @Column({ type: "int", default: 0 }) firstTokenCount!: number;
  @Column({ type: "bigint", default: 0 }) costMicros!: number;
  @Column({ type: "bigint", default: 0 }) cachedTokens!: number;
}

@Entity("ai_failures_daily")
export class AiFailureDaily {
  @PrimaryColumn({ type: "date" }) day!: string;
  @PrimaryColumn({ type: "varchar", length: 150 }) model!: string;
  @PrimaryColumn({ type: "varchar", length: 20 }) reason!: string;
  @Column({ type: "int", default: 0 }) total!: number;
}

@Entity("service_settings")
export class ServiceSetting {
  @PrimaryColumn({ type: "varchar", length: 60 }) name!: string;
  @Column({ type: "json" }) value!: Record<string, unknown>;
  @Column({ type: "int", nullable: true }) updatedBy!: number | null;
  @Column({ type: Date }) updatedAt!: Date;
}
