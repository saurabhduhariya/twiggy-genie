import { archivePath, auditDataset } from "./audit.ts";

// C03 supplies a dedicated migration-role connection scoped to the private schema.
// This small query interface keeps the C02 preparation independent of the pg dependency and DDL.
export interface SeedClient {
  query(sql: string, parameters?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}

type Table = "restaurants" | "dishes";

async function assertNoDrift(client: SeedClient, table: Table, staged: string) {
  // Without LIMIT, PostgreSQL 17 can merge the ordered catalogue with the staged rows.
  // This avoids repeatedly scanning the entire JSON recordset for each existing ID.
  const { rows } = await client.query(
    `SELECT existing.id
       FROM ${table} AS existing
       LEFT JOIN jsonb_populate_recordset(NULL::${table}, $1::jsonb) AS staged
         ON existing.id = staged.id
      WHERE staged.id IS NULL OR existing IS DISTINCT FROM staged
      ORDER BY existing.id`,
    [staged],
  );
  if (rows.length) throw new Error(`seed conflict in ${table}: ${rows[0]?.id}`);
}

async function insertMissing(client: SeedClient, table: Table, staged: string) {
  await client.query(
    `INSERT INTO ${table}
      SELECT staged.*
        FROM jsonb_populate_recordset(NULL::${table}, $1::jsonb) AS staged
       WHERE NOT EXISTS (SELECT 1 FROM ${table} WHERE id = staged.id)
       ORDER BY staged.id`,
    [staged],
  );
}

async function assertCount(client: SeedClient, table: Table, expected: number) {
  const { rows } = await client.query(`SELECT count(*)::int AS count FROM ${table}`);
  if (rows[0]?.count !== expected) throw new Error(`seed count mismatch in ${table}`);
}

/**
 * Prepare the documented all-or-nothing seed using the audited archive.
 * C03 runs this with the actual PostgreSQL schema and verifies idempotency and rollback.
 */
export async function seed(client: SeedClient, path = archivePath) {
  const { catalogue, counts, digest } = auditDataset(path);
  const restaurants = JSON.stringify(catalogue.restaurants);
  const dishes = JSON.stringify(catalogue.dishes);
  await client.query("BEGIN");
  try {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["twiggy_genie_v1_catalogue"]);
    await assertNoDrift(client, "restaurants", restaurants);
    await assertNoDrift(client, "dishes", dishes);
    await insertMissing(client, "restaurants", restaurants);
    await insertMissing(client, "dishes", dishes);
    await assertNoDrift(client, "restaurants", restaurants);
    await assertNoDrift(client, "dishes", dishes);
    await assertCount(client, "restaurants", counts.restaurants);
    await assertCount(client, "dishes", counts.dishes);
    const { rows } = await client.query(
      `SELECT dishes.id FROM dishes
       LEFT JOIN restaurants ON restaurants.id = dishes.restaurant_id
       WHERE restaurants.id IS NULL LIMIT 1`,
    );
    if (rows.length) throw new Error("seed foreign key coverage mismatch");
    await client.query("COMMIT");
    return { digest, counts };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}
