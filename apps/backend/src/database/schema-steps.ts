import {
  QueryRunner,
  TableColumn,
  TableIndex,
  type TableColumnOptions,
} from "typeorm";

export const isPostgres = (runner: QueryRunner) =>
  runner.connection.options.type === "postgres";

export async function isTidb(runner: QueryRunner) {
  if (isPostgres(runner)) return false;
  const [row] = (await runner.query("SELECT VERSION() AS version")) as {
    version: string;
  }[];
  return /tidb/i.test(row?.version ?? "");
}

export const moment = (runner: QueryRunner, name: string) => ({
  name,
  type: isPostgres(runner) ? "timestamp" : "datetime",
  isNullable: true,
});

export async function addColumns(
  runner: QueryRunner,
  table: string,
  columns: TableColumnOptions[],
) {
  for (const column of columns)
    if (!(await runner.hasColumn(table, column.name)))
      await runner.addColumn(table, new TableColumn(column));
}

export async function dropColumns(
  runner: QueryRunner,
  table: string,
  names: string[],
) {
  for (const name of names)
    if (await runner.hasColumn(table, name))
      await runner.dropColumn(table, name);
}

export async function addIndex(
  runner: QueryRunner,
  table: string,
  name: string,
  columnNames: string[],
) {
  const found = await runner.getTable(table);
  const known = found?.indices.some(
    (index) =>
      index.name === name || index.columnNames.join() === columnNames.join(),
  );
  if (!known)
    await runner.createIndex(table, new TableIndex({ name, columnNames }));
}

export async function dropIndex(
  runner: QueryRunner,
  table: string,
  name: string,
) {
  const found = await runner.getTable(table);
  const index = found?.indices.find((item) => item.name === name);
  if (index) await runner.dropIndex(table, index);
}
