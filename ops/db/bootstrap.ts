import { createPool, transaction } from "../../apps/server/src/db/pool.ts";
import type { PoolClient } from "../../apps/server/src/db/pool.ts";
import { assertDisposable, localTarget, roles, testTargets } from "./targets.ts";

async function ensureRole(
  client: PoolClient,
  role: typeof roles.migration | typeof roles.runtime,
  password: string,
) {
  const { rows } = await client.query(
    `SELECT rolcanlogin AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
       AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member = pg_roles.oid) AS restricted
       FROM pg_roles WHERE rolname = $1`,
    [role],
  );
  if (rows.length) {
    if (rows[0]?.restricted !== true)
      throw new Error("Existing database role has unexpected privileges");
    return;
  }
  // PostgreSQL's CREATE ROLE utility command cannot bind a password directly.
  // Let PostgreSQL quote the bound value using format(%L), then execute the returned DDL.
  const result = await client.query<{ ddl: string }>(
    "SELECT format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L', $1::text, $2::text) AS ddl",
    [role, password],
  );
  const ddl = result.rows[0]?.ddl;
  if (!ddl) throw new Error("Role bootstrap failed");
  await client.query(ddl);
}

export async function createPrivateSchemas(client: PoolClient) {
  await client.query(`
    CREATE SCHEMA IF NOT EXISTS twiggy AUTHORIZATION twiggy_migrator;
    CREATE SCHEMA IF NOT EXISTS twiggy_meta AUTHORIZATION twiggy_migrator;
    REVOKE ALL ON SCHEMA twiggy, twiggy_meta FROM PUBLIC, twiggy_runtime;
    GRANT USAGE ON SCHEMA twiggy TO twiggy_runtime;
    ALTER DEFAULT PRIVILEGES FOR ROLE twiggy_migrator REVOKE ALL ON TABLES FROM PUBLIC;
    DO $block$
    DECLARE platform_role text;
    BEGIN
      FOREACH platform_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = platform_role) THEN
          EXECUTE format('REVOKE ALL ON SCHEMA twiggy, twiggy_meta FROM %I', platform_role);
          EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA twiggy, twiggy_meta FROM %I', platform_role);
          EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA twiggy, twiggy_meta FROM %I', platform_role);
          EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE twiggy_migrator REVOKE ALL ON TABLES FROM %I', platform_role);
          EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE twiggy_migrator REVOKE ALL ON FUNCTIONS FROM %I', platform_role);
        END IF;
      END LOOP;
    END
    $block$;
  `);
  const { rows } = await client.query(
    `SELECT count(*)::int AS count FROM pg_namespace
     WHERE nspname IN ('twiggy', 'twiggy_meta') AND nspowner = 'twiggy_migrator'::regrole`,
  );
  if (rows[0]?.count !== 2) throw new Error("Unexpected private schema owner");
}

export async function bootstrap(disposable: boolean, env: NodeJS.ProcessEnv = process.env) {
  const database = disposable ? "twiggy_test" : "twiggy_dev";
  const test = disposable ? testTargets(env) : undefined;
  const admin = localTarget(test?.admin ?? env.BOOTSTRAP_DATABASE_URL, database, "admin");
  const migration = localTarget(
    test?.migration ?? env.MIGRATION_DATABASE_URL,
    database,
    "migration",
  );
  const runtime = localTarget(test?.runtime ?? env.DATABASE_URL, database, "runtime");
  if (admin.port !== migration.port || admin.port !== runtime.port)
    throw new Error("Database target mismatch");
  const pool = createPool(admin.href, "migration");
  try {
    await transaction(pool, async (client) => {
      const { rows } = await client.query(
        "SELECT current_database() AS database, current_user AS role, current_setting('server_version_num')::int AS version",
      );
      const identity = rows[0];
      if (
        identity?.database !== database ||
        identity.role !== roles.admin ||
        Number(identity.version) < 170000 ||
        Number(identity.version) >= 180000
      ) {
        throw new Error("Unexpected bootstrap database identity or PostgreSQL version");
      }
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["twiggy_bootstrap"]);
      if (test) {
        const marker = await client.query(
          "SELECT to_regclass('twiggy_guard.authorization') IS NOT NULL AS exists",
        );
        if (marker.rows[0]?.exists) {
          await assertDisposable(client, test.tokenHash);
        } else {
          const existing = await client.query(`
            SELECT EXISTS (SELECT 1 FROM pg_namespace
              WHERE nspname NOT IN ('public', 'information_schema')
                AND nspname NOT LIKE 'pg_%')
              OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = 'public') AS occupied
          `);
          if (existing.rows[0]?.occupied)
            throw new Error("Refusing to authorize a nonempty test database");
          await client.query(`
            CREATE SCHEMA twiggy_guard;
            REVOKE ALL ON SCHEMA twiggy_guard FROM PUBLIC;
            CREATE TABLE twiggy_guard.authorization (
              singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
              token_hash text NOT NULL
            )
          `);
          await client.query("INSERT INTO twiggy_guard.authorization(token_hash) VALUES ($1)", [
            test.tokenHash,
          ]);
        }
      }
      await ensureRole(client, roles.migration, decodeURIComponent(migration.password));
      await ensureRole(client, roles.runtime, decodeURIComponent(runtime.password));
      await client.query(`
        REVOKE ALL ON DATABASE ${database} FROM PUBLIC, twiggy_migrator, twiggy_runtime;
        GRANT CONNECT ON DATABASE ${database} TO twiggy_migrator, twiggy_runtime;
        REVOKE ALL ON SCHEMA public FROM PUBLIC, twiggy_migrator, twiggy_runtime;
      `);
      await createPrivateSchemas(client);
    });
  } finally {
    await pool.end();
  }
}
