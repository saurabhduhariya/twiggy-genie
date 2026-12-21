import { isDeepStrictEqual } from "node:util";
import { loadMigrations } from "./migrate.ts";
import type { Pool } from "./pool.ts";

// Digest of the complete, ordered PostgreSQL 17 composite rows staged from audited v1.
export const catalogueDigest = "9d597493aa49a7a9ae7d04e5f1087de5bef41cd4602a8440d96dad933a606c59";

export async function isReady(pool: Pool | undefined): Promise<boolean> {
  if (!pool) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const migrations = loadMigrations();
    const first = migrations[0];
    if (!first) return false;
    const result = await Promise.race([
      pool.query<{
        restaurants: number;
        dishes: number;
        migration_checksum: string;
        migration_count: number;
        catalogue_digest: string;
        migration_history: unknown;
      }>("SELECT * FROM twiggy.catalogue_readiness"),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Readiness timeout")), 2_000);
      }),
    ]);
    const row = result.rows[0];
    return (
      row?.restaurants === 120 &&
      row.dishes === 3000 &&
      row.migration_checksum === first.checksum &&
      row.migration_count === migrations.length &&
      isDeepStrictEqual(
        row.migration_history,
        migrations.map(({ id, name, checksum }) => ({ id, name, checksum })),
      ) &&
      row.catalogue_digest === catalogueDigest
    );
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
