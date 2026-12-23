import pg from "pg";
import type { Pool, PoolClient } from "pg";

export type { Pool, PoolClient } from "pg";

export function databaseUrl(value: string | undefined): URL {
  try {
    if (!value) throw new Error();
    const url = new URL(value);
    if (
      !["postgres:", "postgresql:"].includes(url.protocol) ||
      !url.hostname ||
      !url.username ||
      !url.password ||
      !/^\/[A-Za-z0-9_-]+$/.test(url.pathname) ||
      url.hash ||
      [...url.searchParams.keys()].some((key) => key !== "sslmode") ||
      url.searchParams.getAll("sslmode").length > 1 ||
      (url.searchParams.has("sslmode") &&
        !["disable", "require", "verify-ca", "verify-full"].includes(
          url.searchParams.get("sslmode") ?? "",
        ))
    )
      throw new Error();
    // Reject malformed percent escapes before pg parses the connection string.
    decodeURIComponent(url.username);
    decodeURIComponent(url.password);
    return url;
  } catch {
    throw new Error("Invalid database configuration");
  }
}

export function createPool(
  value: string | undefined,
  purpose: "runtime" | "migration" = "runtime",
): Pool {
  const url = databaseUrl(value);
  if (purpose === "runtime" && decodeURIComponent(url.username) !== "twiggy_runtime") {
    throw new Error("Invalid runtime database role");
  }
  const timeout = purpose === "migration" ? 30_000 : 1_000;
  const pool = new pg.Pool({
    connectionString: url.href,
    max: 5,
    connectionTimeoutMillis: purpose === "migration" ? 3_000 : 1_000,
    idleTimeoutMillis: 10_000,
    statement_timeout: timeout,
    query_timeout: timeout + 500,
    options: "-c search_path=pg_catalog,twiggy",
  });
  pool.on("error", () => console.error("Database idle connection failed"));
  return pool;
}

export async function transaction<T>(
  pool: Pool,
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let broken = false;
  // pg-pool removes its idle-client listener during checkout. Connection loss
  // between statements must mark the connection unusable, not crash Node.
  const onConnectionError = () => {
    broken = true;
  };
  client.on("error", onConnectionError);
  try {
    await client.query("BEGIN");
    const result = await operation(client);
    if (broken) throw new Error("Database connection lost");
    await client.query("COMMIT");
    if (broken) throw new Error("Database connection lost");
    return result;
  } catch (error) {
    if (!broken) {
      try {
        await client.query("ROLLBACK");
      } catch {
        broken = true;
      }
    }
    throw error;
  } finally {
    client.removeListener("error", onConnectionError);
    client.release(broken);
  }
}
