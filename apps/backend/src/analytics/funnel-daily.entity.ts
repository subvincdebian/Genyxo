import { Column, Entity, Index, PrimaryGeneratedColumn } from "typeorm";

/** One counter per UTC day, funnel event and label. */
@Entity("funnel_daily")
@Index("UQ_funnel_daily_day_event_label", ["day", "event", "label"], {
  unique: true,
})
export class FunnelDaily {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: "date" })
  day: string;

  @Column({ type: "varchar", length: 40 })
  event: string;

  @Column({ type: "varchar", length: 40, default: "" })
  label: string;

  @Column({ type: "int", unsigned: true, default: 0 })
  count: number;
}
