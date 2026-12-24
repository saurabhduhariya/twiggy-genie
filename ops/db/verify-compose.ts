// Gate verification for a fresh, isolated Compose project on a Linux CI runner.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { isDeepStrictEqual, parseEnv } from "node:util";
import { loadMigrations } from "../../apps/server/src/db/migrate.ts";
import { createPool } from "../../apps/server/src/db/pool.ts";
import { catalogueDigest } from "../../apps/server/src/db/readiness.ts";
import { auditDataset } from "../../packages/catalogue/src/index.ts";
import { assertDisposable, localTarget, testTargets } from "./targets.ts";

const project = process.env.COMPOSE_PROJECT_NAME;
assert(
  project && /^twiggy-ci-[0-9]+-[0-9]+$/.test(project),
  "Expected isolated CI Compose project",
);
assert(!existsSync(".env.db") && !existsSync(".env.runtime"), "Expected fresh credential files");

const secrets: string[] = [];
type CommandResult = { status: number | null; stdout: string; stderr: string };

function execute(command: string, args: string[]): CommandResult {
  console.log(`COMMAND ${command} ${args.join(" ")}`);
  const result = spawnSync(command, args, { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

function report(result: CommandResult) {
  assert(result.status !== null, "Command failed to execute or was interrupted; output suppressed");
  const output = result.stdout + result.stderr;
  assert(
    !secrets.some((secret) => output.includes(secret)),
    "Credential detected; command output suppressed",
  );
  process.stdout.write(output);
  assert.equal(result.status, 0, "Verification command failed");
}

function run(command: string, args: string[]) {
  const result = execute(command, args);
  report(result);
  return result.stdout.trim();
}

function verifyCredentials() {
  // Startup output has been captured but has not yet been printed.
  assert(
    existsSync(".env.db") && existsSync(".env.runtime"),
    "Startup did not generate both credential files",
  );
  const db = parseEnv(readFileSync(".env.db", "utf8"));
  const runtime = parseEnv(readFileSync(".env.runtime", "utf8"));
  const urls = [
    db.BOOTSTRAP_DATABASE_URL,
    db.MIGRATION_DATABASE_URL,
    db.DATABASE_URL,
    db.TEST_BOOTSTRAP_DATABASE_URL,
    db.TEST_MIGRATION_DATABASE_URL,
    db.TEST_DATABASE_URL,
  ];
  for (const value of urls) {
    assert(value, "Missing generated database URL");
    const password = new URL(value).password;
    assert(/^[a-f0-9]{64}$/.test(password), "Invalid generated password");
    secrets.push(value, password);
  }
  for (const token of [
    db.DEV_POSTGRES_PASSWORD,
    db.TEST_POSTGRES_PASSWORD,
    db.TEST_DISPOSABLE_TOKEN,
  ]) {
    assert(token && /^[a-f0-9]{64}$/.test(token), "Invalid generated credential");
    secrets.push(token);
  }
  if (process.env.GITHUB_ACTIONS === "true") {
    for (const secret of new Set(secrets)) console.log(`::add-mask::${secret}`);
  }
  assert(
    isDeepStrictEqual(runtime, { DATABASE_URL: db.DATABASE_URL }),
    "Runtime credential file contains unexpected values",
  );
  for (const file of [".env.db", ".env.runtime"]) {
    assert.equal(statSync(file).mode & 0o777, 0o600, "Credential file permissions");
    assert.equal(
      spawnSync("git", ["check-ignore", "--quiet", file]).status,
      0,
      "Credential file must be ignored",
    );
  }
  assert.equal(
    run("git", ["ls-files", "--", ".env.db", ".env.runtime"]),
    "",
    "Credential files must be untracked",
  );
  console.log(
    "Generated credentials are ignored, untracked, private, and masked on GitHub Actions",
  );
  return db;
}

function verifyHealth() {
  for (const service of ["postgres", "postgres-test"]) {
    const id = run("docker", ["compose", "--env-file", ".env.db", "ps", "-q", service]);
    assert(/^[a-f0-9]{12,64}$/.test(id), "Expected one Compose container per service");
    const state = run("docker", [
      "inspect",
      "--format",
      '{{.State.Status}} {{.State.Health.Status}} {{index .Config.Labels "com.docker.compose.project"}} {{index .Config.Labels "com.docker.compose.service"}}',
      id,
    ]);
    assert.equal(
      state,
      `running healthy ${project} ${service}`,
      "Compose service must be healthy and project-scoped",
    );
  }
}

async function verifyBootstrap(db: NodeJS.ProcessEnv) {
  const test = testTargets(db);
  const pool = createPool(test.admin, "migration");
  try {
    const client = await pool.connect();
    try {
      await assertDisposable(client, test.tokenHash);
    } finally {
      client.release();
    }
    const { rows } = await pool.query(
      "SELECT current_setting('server_version_num')::int AS version",
    );
    assert.equal(rows[0]?.version, 170012, "Test database must run pinned PostgreSQL 17.12");
  } finally {
    await pool.end();
  }
  console.log("Disposable Compose bootstrap marker and PostgreSQL version verified");
}

async function snapshot(db: NodeJS.ProcessEnv) {
  const url = localTarget(db.MIGRATION_DATABASE_URL, "twiggy_dev", "migration");
  const pool = createPool(url.href, "migration");
  try {
    const { catalogue, counts } = auditDataset();
    const restaurants = (
      await pool.query(
        "SELECT to_jsonb(r) AS row, xmin::text AS xid FROM twiggy.restaurants r ORDER BY id",
      )
    ).rows;
    const dishes = (
      await pool.query(
        "SELECT to_jsonb(d) AS row, xmin::text AS xid FROM twiggy.dishes d ORDER BY id",
      )
    ).rows;
    assert(
      isDeepStrictEqual(
        restaurants.map((row) => row.row),
        catalogue.restaurants,
      ),
      "Restaurant source parity failed",
    );
    assert(
      isDeepStrictEqual(
        dishes.map((row) => row.row),
        catalogue.dishes,
      ),
      "Dish source parity failed",
    );
    const state = (await pool.query("SELECT * FROM twiggy.catalogue_readiness")).rows[0];
    const version = (
      await pool.query("SELECT current_setting('server_version_num')::int AS version")
    ).rows[0];
    assert.equal(version?.version, 170012, "Development database must run pinned PostgreSQL 17.12");
    assert.equal(state?.catalogue_digest, catalogueDigest, "Catalogue digest mismatch");
    assert.equal(
      state?.migration_checksum,
      loadMigrations()[0]?.checksum,
      "Migration checksum mismatch",
    );
    const migrations = loadMigrations().map(({ id, name, checksum }) => ({ id, name, checksum }));
    assert.equal(state?.migration_count, migrations.length, "Expected all current migrations");
    assert(isDeepStrictEqual(state?.migration_history, migrations), "Migration history mismatch");
    assert.equal(state?.restaurants, 120);
    assert.equal(state?.dishes, 3000);
    const rowVersionDigest = createHash("sha256")
      .update(JSON.stringify({ restaurants, dishes }))
      .digest("hex");
    const evidence = {
      counts,
      catalogueDigest,
      rowVersionDigest,
      migrationChecksum: state.migration_checksum,
    };
    console.log(JSON.stringify(evidence));
    return evidence;
  } finally {
    await pool.end();
  }
}

async function verifyCompiledServer(db: NodeJS.ProcessEnv) {
  const url = localTarget(db.DATABASE_URL, "twiggy_dev", "runtime");
  const port = 3112;
  const child = spawn(process.execPath, ["apps/server/dist/main.js"], {
    env: { ...process.env, DATABASE_URL: url.href, PORT: String(port) },
    stdio: "ignore",
  });
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
    child.once("error", () => resolve({ code: null, signal: null }));
    child.once("exit", (code, signal) => resolve({ code, signal }));
  });
  let stopped: Awaited<typeof exited> | null = null;
  try {
    assert(child.pid, "Compiled server failed to start");
    let health: Response | undefined;
    for (let attempt = 0; attempt < 40; attempt++) {
      assert(
        child.exitCode === null && child.signalCode === null,
        "Compiled server exited during startup",
      );
      try {
        health = await fetch(`http://127.0.0.1:${port}/healthz`, {
          signal: AbortSignal.timeout(1000),
        });
        break;
      } catch {
        await delay(100);
      }
    }
    assert(health, "Compiled server health endpoint did not respond");
    assert.equal(health.status, 200);
    assert(isDeepStrictEqual(await health.json(), { status: "ok" }));
    const ready = await fetch(`http://127.0.0.1:${port}/readyz`, {
      signal: AbortSignal.timeout(3000),
    });
    assert.equal(ready.status, 200);
    assert(isDeepStrictEqual(await ready.json(), { status: "ready" }));
    console.log("Compiled server /healthz and /readyz returned HTTP 200");
  } finally {
    child.kill("SIGTERM");
    // The child has bounded query/connection timeouts. Bound the verifier cleanup as well.
    stopped = await Promise.race([exited, delay(5000, null, { ref: false })]);
    if (stopped === null) {
      child.kill("SIGKILL");
      await exited;
    }
  }
  assert.deepEqual(
    stopped,
    { code: 0, signal: null },
    "Compiled server did not shut down gracefully",
  );
  console.log("Compiled server graceful shutdown verified");
}

try {
  run("docker", ["--version"]);
  run("docker", ["compose", "version"]);
  run("docker", ["info", "--format", "{{.ServerVersion}}"]);
  const startup = execute("pnpm", ["db:up"]);
  const db = verifyCredentials();
  report(startup);
  verifyHealth();
  await verifyBootstrap(db);
  run("pnpm", ["db:migrate"]);
  run("pnpm", ["db:seed"]);
  const first = await snapshot(db);
  run("pnpm", ["db:seed"]);
  const second = await snapshot(db);
  assert(isDeepStrictEqual(first, second), "Repeated seed changed persisted rows or row versions");
  run("pnpm", ["test:db"]);
  run("pnpm", ["test:api"]);
  run("pnpm", ["check:mcp"]);
  run("pnpm", ["build"]);
  await verifyCompiledServer(db);
  verifyHealth();
  console.log("Compose startup, both seeds, database tests, SDK and compiled readiness verified");
} catch (error) {
  // Never let an unexpected error print a connection string or credential.
  const message =
    error instanceof assert.AssertionError
      ? error.message
      : "Unexpected Compose verification error";
  console.error(
    secrets.some((secret) => message.includes(secret))
      ? "Credential-bearing error suppressed"
      : message,
  );
  process.exitCode = 1;
}
