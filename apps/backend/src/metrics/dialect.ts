import type { DataSource, EntityManager } from "typeorm";

type Value = string | number | boolean | Date | null;

export class Dialect {
  readonly postgres: boolean;

  constructor(private readonly source: DataSource) {
    this.postgres = source.options.type === "postgres";
  }

  text(sql: string) {
    if (!this.postgres) return sql.replaceAll('"', "`");
    let index = 0;
    return sql.replace(/\?/g, () => `$${++index}`);
  }

  async rows<Row>(
    sql: string,
    params: readonly Value[] = [],
    manager: EntityManager = this.source.manager,
  ): Promise<Row[]> {
    return manager.query<Row[]>(this.text(sql), [...params]);
  }

  day(column: string) {
    return this.postgres
      ? `to_char(${column}, 'YYYY-MM-DD')`
      : `DATE_FORMAT(${column}, '%Y-%m-%d')`;
  }

  week(column: string) {
    return this.postgres
      ? `to_char(date_trunc('week', ${column}), 'YYYY-MM-DD')`
      : `DATE_FORMAT(DATE_SUB(${column}, INTERVAL WEEKDAY(${column}) DAY), '%Y-%m-%d')`;
  }
}
