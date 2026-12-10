import { MigrationInterface, QueryRunner, TableIndex } from "typeorm";

interface IndexSpec {
  table: string;
  name: string;
  columnNames: string[];
  isUnique?: boolean;
}

const INDEX_SPECS: IndexSpec[] = [
  {
    table: "users",
    name: "IDX_users_verificationToken",
    columnNames: ["verificationToken"],
  },
  {
    table: "users",
    name: "UQ_users_googleId",
    columnNames: ["googleId"],
    isUnique: true,
  },
  {
    table: "users",
    name: "UQ_users_facebookId",
    columnNames: ["facebookId"],
    isUnique: true,
  },
  {
    table: "transactions",
    name: "UQ_transactions_provider_externalId",
    columnNames: ["provider", "externalId"],
    isUnique: true,
  },
  {
    table: "knowledge_sources",
    name: "IDX_knowledge_sources_projectId",
    columnNames: ["projectId"],
  },
  {
    table: "generated_media",
    name: "IDX_generated_media_jobId",
    columnNames: ["jobId"],
  },
  {
    table: "generated_media",
    name: "IDX_generated_media_conversationId",
    columnNames: ["conversationId"],
  },
  {
    table: "messages",
    name: "IDX_messages_user_alt_id",
    columnNames: ["userId", "alternativeToMessageId", "id"],
  },
];

function sameColumns(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((col, i) => col === b[i]);
}

async function ensureIndex(
  runner: QueryRunner,
  spec: IndexSpec,
): Promise<void> {
  const table = await runner.getTable(spec.table);
  if (!table) return;

  for (const col of spec.columnNames) {
    if (!table.findColumnByName(col)) return;
  }

  const alreadyExists = table.indices.some(
    (idx) =>
      idx.name === spec.name ||
      (sameColumns(idx.columnNames, spec.columnNames) &&
        Boolean(idx.isUnique) === Boolean(spec.isUnique)),
  );
  if (alreadyExists) return;

  await runner.createIndex(
    spec.table,
    new TableIndex({
      name: spec.name,
      columnNames: spec.columnNames,
      isUnique: Boolean(spec.isUnique),
    }),
  );
}

async function dropIndexIfExists(
  runner: QueryRunner,
  spec: IndexSpec,
): Promise<void> {
  const table = await runner.getTable(spec.table);
  if (!table) return;
  const existing = table.indices.find((idx) => idx.name === spec.name);
  if (!existing) return;
  await runner.dropIndex(spec.table, existing);
}

export class AddMissingAuditIndexes1791936000018 implements MigrationInterface {
  name = "AddMissingAuditIndexes1791936000018";

  async up(runner: QueryRunner): Promise<void> {
    for (const spec of INDEX_SPECS) {
      await ensureIndex(runner, spec);
    }
  }

  async down(runner: QueryRunner): Promise<void> {
    for (const spec of [...INDEX_SPECS].reverse()) {
      await dropIndexIfExists(runner, spec);
    }
  }
}
