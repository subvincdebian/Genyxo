import { MigrationInterface, QueryRunner, TableColumn } from "typeorm";

export class BuyerTaxFields1791936000021 implements MigrationInterface {
  name = "BuyerTaxFields1791936000021";

  private columns(runner: QueryRunner): [string, TableColumn][] {
    const postgres = runner.connection.options.type === "postgres";
    const country = (name: string) =>
      new TableColumn({ name, type: "char", length: "2", isNullable: true });
    return [
      ["transactions", country("ipCountry")],
      ["invoices", country("buyerCountry")],
      ["invoices", country("ipCountry")],
      [
        "invoices",
        new TableColumn({
          name: "buyerType",
          type: "varchar",
          length: "10",
          isNullable: true,
        }),
      ],
      [
        "invoices",
        new TableColumn({
          name: "buyerErasedAt",
          type: postgres ? "timestamp" : "datetime",
          isNullable: true,
        }),
      ],
    ];
  }

  async up(runner: QueryRunner) {
    for (const [table, column] of this.columns(runner))
      if (!(await runner.hasColumn(table, column.name)))
        await runner.addColumn(table, column);
  }

  async down(runner: QueryRunner) {
    for (const [table, column] of this.columns(runner).reverse())
      if (await runner.hasColumn(table, column.name))
        await runner.dropColumn(table, column.name);
  }
}
