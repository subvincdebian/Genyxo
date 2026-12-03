import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Tax invoices with gapless numbering per series (invoice_sequences holds the
 * last number used). No foreign keys: invoices are kept for the statutory
 * period even after an account or order is removed.
 */
export class Invoices1791936000020 implements MigrationInterface {
  name = "Invoices1791936000020";

  async up(runner: QueryRunner) {
    if (!(await runner.hasTable("invoice_sequences")))
      await runner.query(
        `CREATE TABLE \`invoice_sequences\` (
          \`series\` varchar(20) NOT NULL,
          \`lastNumber\` int NOT NULL DEFAULT 0,
          PRIMARY KEY (\`series\`)
        ) ENGINE=InnoDB`,
      );
    if (!(await runner.hasTable("invoices")))
      await runner.query(
        `CREATE TABLE \`invoices\` (
          \`id\` int NOT NULL AUTO_INCREMENT,
          \`number\` varchar(32) NOT NULL,
          \`series\` varchar(20) NOT NULL,
          \`sequence\` int NOT NULL,
          \`transactionId\` int NOT NULL,
          \`userId\` int NOT NULL,
          \`issuedAt\` datetime NOT NULL,
          \`orderedAt\` datetime NOT NULL,
          \`paidAt\` datetime NULL,
          \`currency\` char(3) NOT NULL DEFAULT 'USD',
          \`description\` varchar(120) NOT NULL,
          \`credits\` int NOT NULL,
          \`subtotal\` decimal(10,2) NOT NULL,
          \`tax\` decimal(10,2) NOT NULL,
          \`total\` decimal(10,2) NOT NULL,
          \`paymentMethod\` varchar(40) NOT NULL,
          \`seller\` text NOT NULL,
          \`buyer\` text NOT NULL,
          \`taxNote\` varchar(300) NULL,
          \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
          PRIMARY KEY (\`id\`),
          UNIQUE INDEX \`UQ_invoices_number\` (\`number\`),
          UNIQUE INDEX \`UQ_invoices_transaction\` (\`transactionId\`),
          UNIQUE INDEX \`UQ_invoices_series_sequence\` (\`series\`, \`sequence\`),
          INDEX \`IDX_invoices_user\` (\`userId\`)
        ) ENGINE=InnoDB`,
      );
  }

  async down(runner: QueryRunner) {
    // Issued invoices are accounting records; refuse to drop them silently.
    const [row] = (await runner.query(
      "SELECT COUNT(*) AS count FROM invoices",
    )) as { count: string | number }[];
    if (Number(row?.count) > 0)
      throw new Error(
        "Refusing to drop issued invoices; export and archive them first",
      );
    await runner.query("DROP TABLE `invoices`");
    await runner.query("DROP TABLE `invoice_sequences`");
  }
}
