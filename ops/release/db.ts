import { checkServerIdentity, TLSSocket } from "node:tls";
import { migrate } from "../../apps/server/src/db/migrate.ts";
import { createPool, databaseUrl, transaction } from "../../apps/server/src/db/pool.ts";
import { isReady } from "../../apps/server/src/db/readiness.ts";
import { seed } from "../../packages/catalogue/src/index.ts";
import { createPrivateSchemas } from "../db/bootstrap.ts";

type Role = "admin" | "migration" | "runtime";

function isDirectNeonEndpoint(url: URL): boolean {
  return (
    (!url.port || url.port === "5432") &&
    /^ep-[a-z0-9-]+\.(c-[0-9]+\.)?[a-z0-9-]+\.(aws|azure|gcp)\.neon\.tech$/.test(url.hostname) &&
    !url.hostname.split(".", 1)[0]?.endsWith("-pooler")
  );
}

export function releaseTarget(env: NodeJS.ProcessEnv, role: Role) {
  const host = env.RELEASE_DATABASE_HOST;
  const field = {
    admin: "RELEASE_ADMIN_DATABASE_URL",
    migration: "MIGRATION_DATABASE_URL",
    runtime: "DATABASE_URL",
  }[role];
  const url = databaseUrl(env[field]);
  const user = decodeURIComponent(url.username);
  if (
    !host ||
    !/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]+$/.test(host) ||
    url.hostname !== host ||
    url.pathname !== "/twiggy_release" ||
    url.searchParams.get("sslmode") !== "verify-full" ||
    (host.endsWith(".neon.tech") && !isDirectNeonEndpoint(url)) ||
    (role === "migration" && user !== "twiggy_migrator") ||
    (role === "runtime" && user !== "twiggy_runtime") ||
    (role === "admin" && ["twiggy_migrator", "twiggy_runtime"].includes(user))
  )
    throw new Error("Invalid release database target");
  return url;
}

async function run(command: string | undefined) {
  if (
    process.argv.length !== 3 ||
    !["bootstrap", "migrate", "seed", "verify"].includes(command ?? "")
  )
    throw new Error("Unknown release database command");
  const role = command === "bootstrap" ? "admin" : command === "verify" ? "runtime" : "migration";
  const target = releaseTarget(process.env, role);
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0")
    throw new Error("TLS certificate verification must be enabled");
  const pool = createPool(target.href, role === "runtime" ? "runtime" : "migration");
  try {
    await transaction(pool, async (client) => {
      const stream = client.connection.stream;
      if (
        !(stream instanceof TLSSocket) ||
        !stream.authorized ||
        checkServerIdentity(target.hostname, stream.getPeerCertificate())
      )
        throw new Error("Release database TLS verification failed");
      const { rows } = await client.query<{ verified: boolean }>(
        `
        SELECT current_database() = 'twiggy_release'
          AND current_user = $1
          AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999
          AND ($2 OR EXISTS (SELECT 1 FROM pg_stat_ssl WHERE pid = pg_backend_pid() AND ssl))
          AND to_regnamespace('twiggy_guard') IS NULL AS verified
      `,
        [decodeURIComponent(target.username), isDirectNeonEndpoint(target)],
      );
      if (rows[0]?.verified !== true) throw new Error("Release database identity mismatch");
      if (command === "bootstrap") await createPrivateSchemas(client);
      if (command === "verify") {
        const { rows: grants } = await client.query<{ restricted: boolean }>(`
          SELECT has_schema_privilege('twiggy', 'USAGE')
            AND NOT has_schema_privilege('twiggy', 'CREATE')
            AND NOT has_schema_privilege('twiggy_meta', 'USAGE')
            AND NOT has_schema_privilege('public', 'CREATE')
            AND NOT has_table_privilege('twiggy.dishes', 'SELECT')
            AND NOT has_table_privilege('twiggy.dishes', 'INSERT,UPDATE,DELETE,TRUNCATE')
            AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
            AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member = pg_roles.oid) AS restricted
          FROM pg_roles WHERE rolname = current_user
        `);
        if (grants[0]?.restricted !== true) throw new Error("Unexpected runtime grants");
      }
    });
    if (command === "migrate") console.log(JSON.stringify({ applied: await migrate(pool) }));
    if (command === "seed") {
      const client = await pool.connect();
      try {
        console.log(JSON.stringify(await seed(client)));
      } finally {
        client.release();
      }
    }
    if (command === "verify" && !(await isReady(pool)))
      throw new Error("Release catalogue is not ready");
    if (command === "bootstrap" || command === "verify")
      console.log(`Release database ${command} passed`);
  } finally {
    await pool.end();
  }
}

if (import.meta.main) {
  try {
    await run(process.argv[2]);
  } catch {
    console.error(
      "Release database command failed. Check the selected operation, verified TLS, database identity, role grants and migration history.",
    );
    process.exitCode = 1;
  }
}
