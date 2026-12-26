import { createHash } from "node:crypto";
import { databaseUrl } from "../../apps/server/src/db/pool.ts";
import type { PoolClient } from "../../apps/server/src/db/pool.ts";

export const roles = {
  admin: "twiggy_bootstrap",
  migration: "twiggy_migrator",
  runtime: "twiggy_runtime",
} as const;

export function localTarget(
  value: string | undefined,
  database: "twiggy_dev" | "twiggy_test",
  role: keyof typeof roles,
): URL {
  const url = databaseUrl(value);
  if (
    url.hostname !== "127.0.0.1" ||
    !url.port ||
    url.search ||
    url.pathname !== `/${database}` ||
    decodeURIComponent(url.username) !== roles[role]
  ) {
    throw new Error("Database target is not the authorized local database and role");
  }
  return url;
}

export function testTargets(env: NodeJS.ProcessEnv = process.env) {
  if (
    env.TWIGGY_DISPOSABLE_TEST !== "1" ||
    !/^[0-9a-f]{64}$/.test(env.TEST_DISPOSABLE_TOKEN ?? "")
  ) {
    throw new Error("Explicit disposable test authorization required");
  }
  const admin = localTarget(env.TEST_BOOTSTRAP_DATABASE_URL, "twiggy_test", "admin");
  const migration = localTarget(env.TEST_MIGRATION_DATABASE_URL, "twiggy_test", "migration");
  const runtime = localTarget(env.TEST_DATABASE_URL, "twiggy_test", "runtime");
  if (admin.port !== migration.port || admin.port !== runtime.port)
    throw new Error("Test database targets differ");
  for (const value of [env.DATABASE_URL, env.MIGRATION_DATABASE_URL, env.BOOTSTRAP_DATABASE_URL]) {
    if (!value) continue;
    const ordinary = databaseUrl(value);
    if (
      ordinary.pathname === admin.pathname &&
      ["127.0.0.1", "localhost", "[::1]"].includes(ordinary.hostname) &&
      (ordinary.port || "5432") === admin.port
    ) {
      throw new Error("Disposable target overlaps development database");
    }
  }
  return {
    admin: admin.href,
    migration: migration.href,
    runtime: runtime.href,
    tokenHash: createHash("sha256")
      .update(env.TEST_DISPOSABLE_TOKEN ?? "")
      .digest("hex"),
  };
}

export async function assertDisposable(client: PoolClient, tokenHash: string) {
  try {
    const { rows } = await client.query<{ authorized: boolean }>(
      `SELECT current_database() = 'twiggy_test'
        AND current_user = 'twiggy_bootstrap'
        AND EXISTS (SELECT 1 FROM twiggy_guard.authorization WHERE token_hash = $1) AS authorized`,
      [tokenHash],
    );
    if (rows[0]?.authorized !== true) throw new Error();
  } catch {
    throw new Error("Disposable database marker or identity mismatch");
  }
}

async function lockDisposablePurpose(client: PoolClient, tokenHash: string) {
  await assertDisposable(client, tokenHash);
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["twiggy_disposable_purpose"]);
}

// Call inside the same transaction as the reset. The marker lives outside
// the schemas the offline fixtures drop.
export async function assertResettable(client: PoolClient, tokenHash: string) {
  await lockDisposablePurpose(client, tokenHash);
  const { rows } = await client.query(
    "SELECT to_regclass('twiggy_guard.live_campaign') IS NOT NULL AS protected",
  );
  if (rows[0]?.protected) throw new Error("Offline work requires a separate disposable database");
}

export async function protectLiveCampaign(client: PoolClient, tokenHash: string) {
  await lockDisposablePurpose(client, tokenHash);
  await client.query(
    "CREATE TABLE IF NOT EXISTS twiggy_guard.live_campaign (protected_at timestamptz NOT NULL DEFAULT clock_timestamp())",
  );
}
