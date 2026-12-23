import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll } from "vitest";
import { createApp } from "../../apps/server/src/main.ts";
import { createPool, transaction } from "../../apps/server/src/db/pool.ts";
import { migrate } from "../../apps/server/src/db/migrate.ts";
import type { SettingsConfig } from "../../apps/server/src/http/settings.ts";
import { assertDisposable, testTargets } from "../../ops/db/targets.ts";
import { createPrivateSchemas } from "../../ops/db/bootstrap.ts";
import { seed } from "../../packages/catalogue/src/index.ts";

export function fixture(settings: SettingsConfig = {}) {
  const targets = testTargets();
  const admin = createPool(targets.admin, "migration");
  const migration = createPool(targets.migration, "migration");
  const runtime = createPool(targets.runtime);
  let server: Server;
  let base: string;
  beforeAll(async () => {
    await transaction(admin, async (client) => {
      await assertDisposable(client, targets.tokenHash);
      await client.query(
        "DROP SCHEMA IF EXISTS twiggy CASCADE; DROP SCHEMA IF EXISTS twiggy_meta CASCADE",
      );
      await createPrivateSchemas(client);
    });
    await migrate(migration);
    const client = await migration.connect();
    try {
      await seed(client);
    } finally {
      client.release();
    }
    server = createApp(runtime, { enableEval: true, ...settings }).listen(0, "127.0.0.1");
    await once(server, "listening");
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 30_000);
  afterAll(async () => {
    if (server)
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    await Promise.all([admin.end(), migration.end(), runtime.end()]);
  });
  return {
    admin,
    migration,
    runtime,
    get base() {
      return base;
    },
  };
}
