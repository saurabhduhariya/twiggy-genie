import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { transaction } from "./pool.ts";
import type { Pool } from "./pool.ts";

export const migrationDirectory = fileURLToPath(
  new URL("../../../../db/migrations/", import.meta.url),
);
export interface Migration {
  id: number;
  name: string;
  checksum: string;
  sql: string;
}

export function loadMigrations(directory = migrationDirectory): Migration[] {
  const files = readdirSync(directory)
    .filter((name) => name.endsWith(".sql"))
    .sort();
  if (!files.length) throw new Error("No migrations found");
  return files.map((name, index) => {
    const match = /^(\d{3})_[a-z0-9_]+\.sql$/.exec(name);
    const id = index + 1;
    if (!match || Number(match[1]) !== id) throw new Error("Invalid migration sequence");
    const bytes = readFileSync(join(directory, name));
    return {
      id,
      name,
      checksum: createHash("sha256").update(bytes).digest("hex"),
      sql: bytes.toString("utf8"),
    };
  });
}

export async function migrate(pool: Pool, directory = migrationDirectory): Promise<string[]> {
  const migrations = loadMigrations(directory);
  return transaction(pool, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["twiggy_migrations"]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS twiggy_meta.migrations (
        id integer PRIMARY KEY CHECK (id > 0),
        name text NOT NULL UNIQUE,
        checksum text NOT NULL CHECK (checksum ~ '^[0-9a-f]{64}$'),
        applied_at timestamptz NOT NULL DEFAULT clock_timestamp()
      )
    `);
    const { rows } = await client.query<{ id: number; name: string; checksum: string }>(
      "SELECT id, name, checksum FROM twiggy_meta.migrations ORDER BY id",
    );
    for (const [index, applied] of rows.entries()) {
      const migration = migrations[index];
      if (!migration || applied.id !== migration.id || applied.name !== migration.name) {
        throw new Error("Invalid migration history");
      }
      if (applied.checksum !== migration.checksum)
        throw new Error(`Migration checksum mismatch: ${migration.name}`);
    }
    const applied: string[] = [];
    for (const migration of migrations.slice(rows.length)) {
      await client.query(migration.sql);
      await client.query(
        "INSERT INTO twiggy_meta.migrations (id, name, checksum) VALUES ($1, $2, $3)",
        [migration.id, migration.name, migration.checksum],
      );
      applied.push(migration.name);
    }
    return applied;
  });
}
