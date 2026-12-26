import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../apps/server/src/main.ts";
import { createPool, transaction } from "../../apps/server/src/db/pool.ts";
import { loadMigrations, migrate, migrationDirectory } from "../../apps/server/src/db/migrate.ts";
import { catalogueDigest } from "../../apps/server/src/db/readiness.ts";
import { auditDataset, seed } from "../../packages/catalogue/src/index.ts";
import { createPrivateSchemas } from "../../ops/db/bootstrap.ts";
import {
  assertDisposable,
  assertResettable,
  protectLiveCampaign,
  testTargets,
} from "../../ops/db/targets.ts";
import { mintEvaluationToken } from "../../apps/server/src/auth/eval.ts";
import { resolvePrincipal } from "../../apps/server/src/auth/principal.ts";
import { randomUUID } from "node:crypto";

const targets = testTargets();
const admin = createPool(targets.admin, "migration");
const migration = createPool(targets.migration, "migration");
const runtime = createPool(targets.runtime);

async function reset() {
  await transaction(admin, async (client) => {
    await assertResettable(client, targets.tokenHash);
    await client.query(
      "DROP SCHEMA IF EXISTS twiggy CASCADE; DROP SCHEMA IF EXISTS twiggy_meta CASCADE",
    );
    await createPrivateSchemas(client);
  });
}

beforeAll(async () => {
  const client = await admin.connect();
  try {
    await assertDisposable(client, targets.tokenHash);
    const { rows } = await client.query(
      "SELECT current_setting('server_version_num')::int AS version",
    );
    expect(rows[0]?.version).toBeGreaterThanOrEqual(170000);
    expect(rows[0]?.version).toBeLessThan(180000);
  } finally {
    client.release();
  }
});
beforeEach(reset);
afterAll(async () => {
  await Promise.all([admin.end(), migration.end(), runtime.end()]);
});

async function seedCatalogue() {
  const client = await migration.connect();
  try {
    return await seed(client);
  } finally {
    client.release();
  }
}

async function migrateAndSeed() {
  await migrate(migration);
  return seedCatalogue();
}

async function ledger() {
  return (
    await migration.query(
      "SELECT id, name, checksum, applied_at FROM twiggy_meta.migrations ORDER BY id",
    )
  ).rows;
}

async function snapshot() {
  const restaurants = (
    await migration.query(
      "SELECT to_jsonb(r) AS row, xmin::text AS xid FROM twiggy.restaurants r ORDER BY id",
    )
  ).rows;
  const dishes = (
    await migration.query(
      "SELECT to_jsonb(d) AS row, xmin::text AS xid FROM twiggy.dishes d ORDER BY id",
    )
  ).rows;
  return { restaurants, dishes };
}

function temporaryMigrations(extra: string, changed = false) {
  const directory = mkdtempSync(join(tmpdir(), "twiggy-migration-test-"));
  const migrations = loadMigrations();
  for (const item of migrations) {
    const original = readFileSync(join(migrationDirectory, item.name), "utf8");
    writeFileSync(
      join(directory, item.name),
      changed && item.id === 1 ? `${original}\n-- drift\n` : original,
    );
  }
  if (extra)
    writeFileSync(
      join(directory, `${String(migrations.length + 1).padStart(3, "0")}_deliberate_failure.sql`),
      extra,
    );
  return directory;
}

async function expectLockReleased() {
  const client = await migration.connect();
  try {
    const { rows } = await client.query("SELECT pg_try_advisory_lock(hashtext($1)) AS acquired", [
      "twiggy_migrations",
    ]);
    expect(rows[0]?.acquired).toBe(true);
    await client.query("SELECT pg_advisory_unlock(hashtext($1))", ["twiggy_migrations"]);
  } finally {
    client.release();
  }
}

async function httpStatus(pool: typeof runtime | undefined, path: string) {
  const server = createApp(pool).listen(0, "127.0.0.1");
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.once("listening", resolve);
    });
    const address = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${address.port}${path}`);
    return { status: response.status, body: await response.json() };
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

const unavailable = { status: 503, body: { status: "unavailable" } };
const ready = { status: 200, body: { status: "ready" } };

describe("actual PostgreSQL migration ledger", () => {
  it("applies once, records the file checksum and repeats without changes", async () => {
    const migrations = loadMigrations();
    expect(await migrate(migration)).toEqual(migrations.map((item) => item.name));
    const initial = await ledger();
    expect(initial).toEqual(
      migrations.map(({ id, name, checksum }) => ({
        id,
        name,
        checksum,
        applied_at: expect.any(Date),
      })),
    );
    expect(await migrate(migration)).toEqual([]);
    expect(await ledger()).toEqual(initial);
    await expectLockReleased();
  });

  it("serializes concurrent migration processes using actual PostgreSQL advisory locks", async () => {
    const other = createPool(targets.migration, "migration");
    const lock = await migration.connect();
    try {
      await lock.query("BEGIN");
      await lock.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["twiggy_migrations"]);
      let finished = 0;
      const a = migrate(migration).finally(() => {
        finished++;
      });
      const b = migrate(other).finally(() => {
        finished++;
      });
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(finished).toBe(0);
      await lock.query("COMMIT");
      const results = await Promise.all([a, b]);
      expect(results.map((result) => result.length).sort()).toEqual([0, loadMigrations().length]);
      expect(await ledger()).toHaveLength(loadMigrations().length);
      await expectLockReleased();
    } finally {
      await lock.query("ROLLBACK");
      lock.release();
      await other.end();
    }
  });

  it("rejects a modified applied migration without altering history", async () => {
    await migrate(migration);
    const initial = await ledger();
    const directory = temporaryMigrations("", true);
    try {
      await expect(migrate(migration, directory)).rejects.toThrow("Migration checksum mismatch");
      expect(await ledger()).toEqual(initial);
      await expectLockReleased();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("rolls back both DDL and ledger when migration SQL fails, releasing the lock", async () => {
    const directory = temporaryMigrations(
      "CREATE TABLE twiggy.rollback_probe (id int); SELECT nonexistent_function();",
    );
    try {
      await expect(migrate(migration, directory)).rejects.toMatchObject({ code: "42883" });
      const { rows } = await migration.query(
        "SELECT to_regclass('twiggy.restaurants') AS restaurants, to_regclass('twiggy.rollback_probe') AS probe, to_regclass('twiggy_meta.migrations') AS ledger",
      );
      expect(rows[0]).toEqual({ restaurants: null, probe: null, ledger: null });
      await expectLockReleased();
      expect(await migrate(migration)).toEqual(loadMigrations().map((item) => item.name));
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("rejects invalid migration history with an unknown ID", async () => {
    await migrate(migration);
    const unknownId = loadMigrations().length + 1;
    await migration.query(
      "INSERT INTO twiggy_meta.migrations (id,name,checksum) VALUES ($1,$2,$3)",
      [unknownId, `${String(unknownId).padStart(3, "0")}_unknown.sql`, "0".repeat(64)],
    );
    await expect(migrate(migration)).rejects.toThrow("Invalid migration history");
    expect(await ledger()).toHaveLength(loadMigrations().length + 1);
    await expectLockReleased();
  });

  it("upgrades the real 002 schema and preserves catalogue, identity, profile, cart and receipt rows", async () => {
    const directory = mkdtempSync(join(tmpdir(), "twiggy-upgrade-002-"));
    try {
      for (const item of loadMigrations().slice(0, 2))
        writeFileSync(join(directory, item.name), item.sql);
      expect(await migrate(migration, directory)).toEqual([
        "001_catalogue.sql",
        "002_identity.sql",
      ]);
      await seedCatalogue();
      const { token } = await mintEvaluationToken(runtime, {
        city: "Bengaluru",
        diet: "jain",
        allergens: ["peanut"],
        budget: 300,
      });
      const owner = await resolvePrincipal(runtime, undefined, token, "rest");
      const registeredSubject = randomUUID();
      const registered = await resolvePrincipal(
        runtime,
        async () => ({
          subject: registeredSubject,
          expiresAt: new Date(Date.now() + 600000),
        }),
        "fixture-verified",
        "rest",
      );
      const registeredAddress = (
        await migration.query<{ id: string }>(
          "INSERT INTO twiggy.addresses(user_id,label,city,lat,lng,simulated) VALUES ($1,'Home','Bengaluru',12.97,77.59,false) RETURNING id",
          [registered.userId],
        )
      ).rows[0];
      if (!registeredAddress) throw new Error("Missing registered address");
      await migration.query(
        "INSERT INTO twiggy.profiles(user_id,diet,allergens,budget_paise,address_id,version) VALUES ($1,'veg',ARRAY['dairy'],35000,$2,2)",
        [registered.userId, registeredAddress.id],
      );
      const cart = (
        await migration.query("SELECT id FROM twiggy.carts WHERE user_id=$1", [owner.userId])
      ).rows[0];
      await migration.query("UPDATE twiggy.carts SET constraints=$2,version=3 WHERE user_id=$1", [
        owner.userId,
        { maxTotal: 250, allergens: ["soy"] },
      ]);
      await migration.query(
        "INSERT INTO twiggy.receipts(user_id,operation,key,request_hash,result,expires_at) VALUES ($1,'cart.fixture',$2,$3,$4,clock_timestamp()+interval '24 hours')",
        [owner.userId, randomUUID(), Buffer.alloc(32, 1), { id: cart.id, version: 3 }],
      );
      const oldLedger = await ledger();
      const oldCatalogue = await snapshot();
      const identity = async () => {
        const records = [];
        for (const table of ["users", "profiles", "addresses", "tokens", "carts", "receipts"])
          records.push(
            (
              await migration.query(
                `SELECT to_jsonb(r) AS row,xmin::text AS xid FROM twiggy.${table} r ORDER BY to_jsonb(r)::text`,
              )
            ).rows,
          );
        return records;
      };
      const before = await identity();
      const commerce = loadMigrations()[2];
      if (!commerce) throw new Error("Missing migration 003");
      writeFileSync(join(directory, commerce.name), commerce.sql);
      expect(await migrate(migration, directory)).toEqual(["003_commerce.sql"]);
      expect((await ledger()).slice(0, 2)).toEqual(oldLedger);
      expect(await identity()).toEqual(before);
      expect(await snapshot()).toEqual(oldCatalogue);
      expect(
        (await runtime.query("SELECT count(*)::int AS count FROM twiggy.cart_items")).rows[0]
          ?.count,
      ).toBe(0);
      const locks = loadMigrations()[3];
      if (!locks) throw new Error("Missing migration 004");
      writeFileSync(join(directory, locks.name), locks.sql);
      expect(await migrate(migration, directory)).toEqual(["004_catalogue_locks.sql"]);
      const beforeGenie = await ledger();
      expect(await migrate(migration)).toEqual([
        "005_genie.sql",
        "006_genie_provider_quota.sql",
        "007_genie_model_quota.sql",
        "008_genie_turn_lease.sql",
      ]);
      expect((await ledger()).slice(0, 4)).toEqual(beforeGenie);
      expect(await identity()).toEqual(before);
      expect(await snapshot()).toEqual(oldCatalogue);
      expect(await migrate(migration)).toEqual([]);
      expect(await httpStatus(runtime, "/readyz")).toEqual(ready);
      expect(await resolvePrincipal(runtime, undefined, token, "rest")).toEqual(owner);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe("actual catalogue seed", () => {
  it("serializes concurrent seeds and preserves the exact catalogue", async () => {
    await migrate(migration);
    const results = await Promise.all([seedCatalogue(), seedCatalogue()]);
    expect(results[0]).toEqual(results[1]);
    const { catalogue } = auditDataset();
    const stored = await snapshot();
    expect(stored.restaurants.map((row) => row.row)).toEqual(catalogue.restaurants);
    expect(stored.dishes.map((row) => row.row)).toEqual(catalogue.dishes);
  });
  it("persists each original attribute, preserves 25 dishes per restaurant and repeats with unchanged row versions", async () => {
    const { catalogue } = auditDataset();
    const first = await migrateAndSeed();
    expect(first.counts).toEqual({ restaurants: 120, dishes: 3000, intents: 40, spiceZero: 430 });
    const stored = await snapshot();
    expect(stored.restaurants.map((row) => row.row)).toEqual(catalogue.restaurants);
    expect(stored.dishes.map((row) => row.row)).toEqual(catalogue.dishes);
    const { rows } = await migration.query(
      "SELECT restaurant_id, count(*)::int AS count FROM twiggy.dishes GROUP BY restaurant_id ORDER BY restaurant_id",
    );
    expect(rows).toEqual(catalogue.restaurants.map(({ id }) => ({ restaurant_id: id, count: 25 })));
    expect(await seedCatalogue()).toEqual(first);
    expect(await snapshot()).toEqual(stored);
    const result = await runtime.query("SELECT catalogue_digest FROM twiggy.catalogue_readiness");
    expect(result.rows[0]?.catalogue_digest).toBe(catalogueDigest);
  });

  it("rejects conflicting existing records without inserting or changing other data", async () => {
    await migrate(migration);
    const { catalogue } = auditDataset();
    const first = catalogue.restaurants[0];
    expect(first).toBeDefined();
    await migration.query(
      "INSERT INTO twiggy.restaurants SELECT * FROM jsonb_populate_record(NULL::twiggy.restaurants,$1::jsonb)",
      [JSON.stringify({ ...first, name: "deliberate conflict" })],
    );
    const before = await snapshot();
    await expect(seedCatalogue()).rejects.toThrow("seed conflict in restaurants: R001");
    expect(await snapshot()).toEqual(before);
    expect(await httpStatus(runtime, "/readyz")).toEqual(unavailable);
    await migration.query("UPDATE twiggy.restaurants SET id='R121' WHERE id='R001'");
    const extra = await snapshot();
    await expect(seedCatalogue()).rejects.toThrow("seed conflict in restaurants: R121");
    expect(await snapshot()).toEqual(extra);
  });

  it("rolls back parent inserts if a real child insert fails and recovers after correction", async () => {
    await migrate(migration);
    await migration.query(`
      CREATE FUNCTION twiggy.fail_seed() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'deliberate child failure'; END $$;
      CREATE TRIGGER fail_seed BEFORE INSERT ON twiggy.dishes FOR EACH ROW EXECUTE FUNCTION twiggy.fail_seed();
    `);
    await expect(seedCatalogue()).rejects.toThrow("deliberate child failure");
    expect(await snapshot()).toEqual({ restaurants: [], dishes: [] });
    expect(await httpStatus(runtime, "/readyz")).toEqual(unavailable);
    await migration.query(
      "DROP TRIGGER fail_seed ON twiggy.dishes; DROP FUNCTION twiggy.fail_seed()",
    );
    await seedCatalogue();
    expect(await httpStatus(runtime, "/readyz")).toEqual(ready);
  });

  it("enforces foreign keys, catalogue constraints and unique IDs in SQL", async () => {
    await migrateAndSeed();
    const checks = [
      ["UPDATE twiggy.dishes SET restaurant_id='R999' WHERE id='D0001'", "23503"],
      ["DELETE FROM twiggy.restaurants WHERE id='R001'", "23503"],
      ["UPDATE twiggy.dishes SET id='D0001' WHERE id='D0002'", "23505"],
      ["UPDATE twiggy.dishes SET id='INVALID' WHERE id='D0001'", "23514"],
      ["UPDATE twiggy.dishes SET price_paise=0 WHERE id='D0001'", "23514"],
      ["UPDATE twiggy.dishes SET price_paise=100001 WHERE id='D0001'", "23514"],
      ["UPDATE twiggy.dishes SET price_paise=NULL WHERE id='D0001'", "23502"],
      ["UPDATE twiggy.dishes SET veg_type='unknown' WHERE id='D0001'", "23514"],
      ["UPDATE twiggy.dishes SET veg_type='egg', jain_friendly=true WHERE id='D0001'", "23514"],
      ["UPDATE twiggy.dishes SET spice_level=-1 WHERE id='D0001'", "23514"],
      ["UPDATE twiggy.dishes SET spice_level=6 WHERE id='D0001'", "23514"],
      ["UPDATE twiggy.dishes SET allergens=NULL WHERE id='D0001'", "23502"],
      ["UPDATE twiggy.dishes SET allergens=ARRAY['fish'] WHERE id='D0001'", "23514"],
      ["UPDATE twiggy.dishes SET allergens=ARRAY['egg','egg'] WHERE id='D0001'", "23514"],
      ["UPDATE twiggy.dishes SET allergens=ARRAY['egg',NULL] WHERE id='D0001'", "23514"],
      ["UPDATE twiggy.dishes SET allergens=ARRAY[['egg'],['dairy']] WHERE id='D0001'", "23514"],
      ["UPDATE twiggy.dishes SET prep_minutes=241 WHERE id='D0001'", "23514"],
      ["UPDATE twiggy.restaurants SET lat=91 WHERE id='R001'", "23514"],
      ["UPDATE twiggy.restaurants SET rating=5.1 WHERE id='R001'", "23514"],
      ["UPDATE twiggy.restaurants SET city='Unknown' WHERE id='R001'", "23514"],
      ["UPDATE twiggy.restaurants SET price_band=5 WHERE id='R001'", "23514"],
      ["UPDATE twiggy.restaurants SET open_hours='99:99-10:00' WHERE id='R001'", "23514"],
    ] as const;
    const before = await snapshot();
    for (const [sql, code] of checks)
      await expect(migration.query(sql)).rejects.toMatchObject({ code });
    expect(await snapshot()).toEqual(before);
    const { rows } = await migration.query(
      "SELECT count(*)::int AS count FROM twiggy.dishes WHERE cardinality(allergens)=0",
    );
    expect(rows[0]?.count).toBe(875);
    const spice = await migration.query(
      "SELECT count(*)::int AS count FROM twiggy.dishes WHERE spice_level=0",
    );
    expect(spice.rows[0]?.count).toBe(430);
    const unique = await migration.query(
      "SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid='twiggy.dishes'::regclass AND contype='u'",
    );
    expect(unique.rows.map((row) => row.definition)).toContain("UNIQUE (restaurant_id, id)");
  });
});

describe("actual role isolation and disposable marker", () => {
  it("verifies the explicit marker and rejects a wrong marker on the actual server", async () => {
    const client = await admin.connect();
    try {
      await expect(assertDisposable(client, "0".repeat(64))).rejects.toThrow(
        "marker or identity mismatch",
      );
      await expect(assertDisposable(client, targets.tokenHash)).resolves.toBeUndefined();
    } finally {
      client.release();
    }
  });

  it("rejects an offline schema reset on a marker-authorized live campaign", async () => {
    const rollback = new Error("rollback campaign protection fixture");
    await expect(
      transaction(admin, async (client) => {
        await assertResettable(client, targets.tokenHash);
        await protectLiveCampaign(client, targets.tokenHash);
        await expect(assertDisposable(client, targets.tokenHash)).resolves.toBeUndefined();
        await expect(assertResettable(client, targets.tokenHash)).rejects.toThrow(
          "Offline work requires a separate disposable database",
        );
        throw rollback;
      }),
    ).rejects.toBe(rollback);
    await expect(
      transaction(admin, (client) => assertResettable(client, targets.tokenHash)),
    ).resolves.toBeUndefined();
  });

  it("allows serving views only and denies writes, DDL, ledger access and role escalation", async () => {
    await migrateAndSeed();
    const before = await snapshot();
    const restaurant = await runtime.query("SELECT * FROM twiggy.serving_restaurants WHERE id=$1", [
      "R001",
    ]);
    expect(restaurant.rows[0]).toMatchObject({ id: "R001" });
    expect(restaurant.rows[0]).not.toHaveProperty("description");
    const dish = await runtime.query("SELECT * FROM twiggy.serving_dishes WHERE id=$1", ["D0001"]);
    expect(dish.rows[0]).toMatchObject({ id: "D0001", price_paise: 34300 });
    const denied = [
      "SELECT description FROM twiggy.restaurants",
      "SELECT * FROM twiggy.dishes",
      "UPDATE twiggy.serving_dishes SET price_paise=1",
      "INSERT INTO twiggy.dishes (id) VALUES ('D9999')",
      "DELETE FROM twiggy.restaurants",
      "TRUNCATE twiggy.dishes",
      "ALTER TABLE twiggy.dishes ADD COLUMN unauthorized text",
      "CREATE TABLE twiggy.unauthorized (id int)",
      "CREATE TEMP TABLE unauthorized (id int)",
      "CREATE SCHEMA unauthorized",
      "SELECT * FROM twiggy_meta.migrations",
      "DELETE FROM twiggy_meta.migrations",
      "SELECT * FROM twiggy_guard.authorization",
      "SET ROLE twiggy_migrator",
      "SET ROLE twiggy_bootstrap",
    ];
    for (const sql of denied)
      await expect(runtime.query(sql)).rejects.toMatchObject({ code: "42501" });
    expect(await snapshot()).toEqual(before);
  });
});

describe("HTTP process liveness and bounded database readiness", () => {
  it("serves health without a database and returns generic unavailable readiness", async () => {
    expect(await httpStatus(undefined, "/healthz")).toEqual({
      status: 200,
      body: { status: "ok" },
    });
    expect(await httpStatus(undefined, "/readyz")).toEqual(unavailable);
  });

  it("rejects missing migration, empty catalogue, incomplete catalogue and same-count drift, then recovers", async () => {
    expect(await httpStatus(runtime, "/readyz")).toEqual(unavailable);
    await migrate(migration);
    expect(await httpStatus(runtime, "/readyz")).toEqual(unavailable);
    await seedCatalogue();
    expect(await httpStatus(runtime, "/readyz")).toEqual(ready);
    await migration.query("DELETE FROM twiggy.dishes WHERE id='D0001'");
    expect(await httpStatus(runtime, "/readyz")).toEqual(unavailable);
    await seedCatalogue();
    expect(await httpStatus(runtime, "/readyz")).toEqual(ready);
    await migration.query("UPDATE twiggy.dishes SET price_paise=1 WHERE id='D0001'");
    expect(await httpStatus(runtime, "/readyz")).toEqual(unavailable);
    await migration.query("UPDATE twiggy.dishes SET price_paise=34300 WHERE id='D0001'");
    expect(await httpStatus(runtime, "/readyz")).toEqual(ready);
    await migration.query("UPDATE twiggy_meta.migrations SET checksum=$1 WHERE id=3", [
      "0".repeat(64),
    ]);
    expect(await httpStatus(runtime, "/readyz")).toEqual(unavailable);
    await migration.query("UPDATE twiggy_meta.migrations SET checksum=$1 WHERE id=3", [
      loadMigrations()[2]?.checksum,
    ]);
    expect(await httpStatus(runtime, "/readyz")).toEqual(ready);
    await migration.query("UPDATE twiggy_meta.migrations SET checksum=$1 WHERE id=2", [
      "0".repeat(64),
    ]);
    expect(await httpStatus(runtime, "/readyz")).toEqual(unavailable);
    await migration.query("UPDATE twiggy_meta.migrations SET checksum=$1 WHERE id=2", [
      loadMigrations()[1]?.checksum,
    ]);
    expect(await httpStatus(runtime, "/readyz")).toEqual(ready);
    await migration.query("UPDATE twiggy_meta.migrations SET checksum=$1 WHERE id=1", [
      "0".repeat(64),
    ]);
    expect(await httpStatus(runtime, "/readyz")).toEqual(unavailable);
    await migration.query("DELETE FROM twiggy_meta.migrations WHERE id=1");
    expect(await httpStatus(runtime, "/readyz")).toEqual(unavailable);
  });

  it("bounds an unreachable database and never exposes credentials or SQL errors", async () => {
    const url = new URL(targets.runtime);
    url.port = "1";
    const unreachable = createPool(url.href);
    try {
      const started = performance.now();
      expect(await httpStatus(unreachable, "/readyz")).toEqual(unavailable);
      expect(performance.now() - started).toBeLessThan(3000);
      expect(await httpStatus(unreachable, "/healthz")).toEqual({
        status: 200,
        body: { status: "ok" },
      });
    } finally {
      await unreachable.end();
    }
  });

  it("bounds a blocked query and recovers when the PostgreSQL lock is released", async () => {
    await migrateAndSeed();
    const lock = await migration.connect();
    try {
      await lock.query("BEGIN");
      await lock.query("LOCK TABLE twiggy.dishes IN ACCESS EXCLUSIVE MODE");
      const started = performance.now();
      expect(await httpStatus(runtime, "/readyz")).toEqual(unavailable);
      expect(performance.now() - started).toBeLessThan(3000);
      await lock.query("ROLLBACK");
      expect(await httpStatus(runtime, "/readyz")).toEqual(ready);
    } finally {
      await lock.query("ROLLBACK");
      lock.release();
    }
  });
});
