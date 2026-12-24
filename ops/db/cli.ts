import { createPool } from "../../apps/server/src/db/pool.ts";
import { migrate } from "../../apps/server/src/db/migrate.ts";
import { seed } from "../../packages/catalogue/src/index.ts";
import { bootstrap } from "./bootstrap.ts";
import { assertDisposable, localTarget, testTargets } from "./targets.ts";

async function run() {
  const command = process.argv[2];
  const test = process.argv[3] === "--test";
  if (command === "bootstrap") {
    await bootstrap(test);
    console.log("Database roles and schemas bootstrapped");
    return;
  }
  if (command !== "migrate" && command !== "seed") throw new Error("Unknown database command");
  const target = test ? testTargets() : undefined;
  if (target) {
    const admin = createPool(target.admin, "migration");
    try {
      const client = await admin.connect();
      try {
        await assertDisposable(client, target.tokenHash);
      } finally {
        client.release();
      }
    } finally {
      await admin.end();
    }
  }
  const url =
    target?.migration ??
    localTarget(process.env.MIGRATION_DATABASE_URL, "twiggy_dev", "migration").href;
  const pool = createPool(url, "migration");
  try {
    if (command === "migrate") console.log(JSON.stringify({ applied: await migrate(pool) }));
    else {
      const client = await pool.connect();
      try {
        console.log(JSON.stringify(await seed(client)));
      } finally {
        client.release();
      }
    }
  } finally {
    await pool.end();
  }
}

try {
  await run();
} catch (error) {
  // Only deliberate, identifier-only errors are suitable for public command output.
  const message = error instanceof Error ? error.message : "";
  if (
    /^(Migration checksum mismatch: [0-9a-z_]+\.sql|Invalid migration history|Invalid migration sequence|No migrations found|seed conflict in (restaurants|dishes): [RD][0-9]+|seed count mismatch in (restaurants|dishes)|seed foreign key coverage mismatch|Explicit disposable test authorization required|Database target is not the authorized local database and role|Disposable database marker or identity mismatch)$/.test(
      message,
    )
  ) {
    console.error(message);
  } else {
    console.error(
      "Database command failed; check local configuration, server availability and schema",
    );
  }
  process.exitCode = 1;
}
