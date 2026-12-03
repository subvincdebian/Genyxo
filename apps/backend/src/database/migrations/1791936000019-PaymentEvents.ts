import {
  MigrationInterface,
  QueryRunner,
  Table,
  TableColumn,
  TableIndex,
} from "typeorm";

/**
 * Payment audit trail (payment_events) and the fields reconciliation needs
 * on transactions: the NOWPayments payment id and when we last asked about it.
 */
export class PaymentEvents1791936000019 implements MigrationInterface {
  name = "PaymentEvents1791936000019";
  async up(runner: QueryRunner) {
    if (!(await runner.hasTable("payment_events"))) {
      await runner.createTable(
        new Table({
          name: "payment_events",
          columns: [
            {
              name: "id",
              type: "int",
              isPrimary: true,
              isGenerated: true,
              generationStrategy: "increment",
            },
            {
              name: "provider",
              type: "varchar",
              length: "20",
              default: "'NOWPAYMENTS'",
            },
            { name: "source", type: "enum", enum: ["IPN", "RECONCILE"] },
            {
              name: "outcome",
              type: "enum",
              enum: [
                "APPLIED",
                "UNCHANGED",
                "BAD_SIGNATURE",
                "MISMATCH",
                "UNKNOWN_ORDER",
                "INVALID",
                "ERROR",
              ],
            },
            { name: "orderId", type: "int", isNullable: true },
            {
              name: "paymentId",
              type: "varchar",
              length: "64",
              isNullable: true,
            },
            {
              name: "invoiceId",
              type: "varchar",
              length: "64",
              isNullable: true,
            },
            {
              name: "providerStatus",
              type: "varchar",
              length: "32",
              isNullable: true,
            },
            { name: "signatureValid", type: "tinyint", isNullable: true },
            {
              name: "statusBefore",
              type: "varchar",
              length: "20",
              isNullable: true,
            },
            {
              name: "statusAfter",
              type: "varchar",
              length: "20",
              isNullable: true,
            },
            { name: "creditsAdded", type: "int", default: 0 },
            { name: "note", type: "varchar", length: "255", isNullable: true },
            {
              name: "sourceIp",
              type: "varchar",
              length: "64",
              isNullable: true,
            },
            { name: "payload", type: "json", isNullable: true },
            {
              name: "createdAt",
              type: "datetime",
              precision: 6,
              default: "CURRENT_TIMESTAMP(6)",
            },
          ],
        }),
      );
      await runner.createIndices("payment_events", [
        new TableIndex({
          name: "IDX_payment_events_order_created",
          columnNames: ["orderId", "createdAt"],
        }),
        new TableIndex({
          name: "IDX_payment_events_payment",
          columnNames: ["paymentId"],
        }),
        new TableIndex({
          name: "IDX_payment_events_created",
          columnNames: ["createdAt"],
        }),
      ]);
    }
    if (!(await runner.hasColumn("transactions", "paymentId"))) {
      await runner.addColumn(
        "transactions",
        new TableColumn({
          name: "paymentId",
          type: "varchar",
          length: "64",
          isNullable: true,
        }),
      );
      await runner.createIndex(
        "transactions",
        new TableIndex({
          name: "IDX_transactions_payment",
          columnNames: ["paymentId"],
        }),
      );
    }
    if (!(await runner.hasColumn("transactions", "checkedAt"))) {
      await runner.addColumn(
        "transactions",
        new TableColumn({
          name: "checkedAt",
          type: "datetime",
          isNullable: true,
        }),
      );
    }
  }
  async down(runner: QueryRunner) {
    if (await runner.hasColumn("transactions", "checkedAt"))
      await runner.dropColumn("transactions", "checkedAt");
    if (await runner.hasColumn("transactions", "paymentId")) {
      await runner.dropIndex("transactions", "IDX_transactions_payment");
      await runner.dropColumn("transactions", "paymentId");
    }
    await runner.dropTable("payment_events", true);
  }
}
