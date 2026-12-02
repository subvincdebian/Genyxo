import { MigrationInterface, QueryRunner, TableColumn } from "typeorm";

/** Keeps the NOWPayments invoice link so checkout can resume an unpaid order. */
export class TransactionInvoiceUrl1791936000018 implements MigrationInterface {
  name = "TransactionInvoiceUrl1791936000018";
  async up(runner: QueryRunner) {
    if (await runner.hasColumn("transactions", "invoiceUrl")) return;
    await runner.addColumn(
      "transactions",
      new TableColumn({
        name: "invoiceUrl",
        type: "varchar",
        length: "512",
        isNullable: true,
      }),
    );
  }
  async down(runner: QueryRunner) {
    if (await runner.hasColumn("transactions", "invoiceUrl"))
      await runner.dropColumn("transactions", "invoiceUrl");
  }
}
