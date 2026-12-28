import * as path from "node:path";

// The historical MySQL baseline and ALTER statements are dialect-specific.
export const postgresMigrations = [
  path.join(__dirname, "postgres/*{.ts,.js}"),
  path.join(__dirname, "migrations/*-AddMissingAuditIndexes{.ts,.js}"),
  path.join(__dirname, "migrations/*-EnterpriseMultitenancyAndRls{.ts,.js}"),
  path.join(__dirname, "migrations/*-BuyerTaxFields{.ts,.js}"),
  path.join(__dirname, "migrations/*-ChatArtifacts{.ts,.js}"),
  path.join(__dirname, "migrations/*-ChatHandoffs{.ts,.js}"),
  path.join(__dirname, "migrations/*-StaffPortal{.ts,.js}"),
  path.join(__dirname, "migrations/*-NotificationLinks{.ts,.js}"),
  path.join(__dirname, "migrations/*-ChatTrash{.ts,.js}"),
  path.join(__dirname, "migrations/*-StoredFiles{.ts,.js}"),
  path.join(__dirname, "migrations/*-MessageSearch{.ts,.js}"),
];
