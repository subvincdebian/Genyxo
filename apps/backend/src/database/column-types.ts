import "dotenv/config";

// Decorators run before Nest initializes ConfigModule.
export function largeColumn(mysql: "longblob" | "longtext" | "mediumtext") {
  if (
    process.env.DB_TYPE === "postgres" ||
    process.env.DATABASE_URL?.startsWith("postgres")
  ) {
    return mysql === "longblob" ? "bytea" : "text";
  }
  return mysql;
}
