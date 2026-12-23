import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { createPool } from "../../apps/server/src/db/pool.ts";
import { assertDisposable, testTargets } from "../../ops/db/targets.ts";

export async function usingCompiledServer(run: (base: string) => Promise<void>) {
  const targets = testTargets();
  const bootstrap = createPool(targets.admin, "migration");
  try {
    const client = await bootstrap.connect();
    try {
      await assertDisposable(client, targets.tokenHash);
    } finally {
      client.release();
    }
  } finally {
    await bootstrap.end();
  }

  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = (socket.address() as AddressInfo).port;
  await new Promise<void>((resolve, reject) =>
    socket.close((error) => (error ? reject(error) : resolve())),
  );
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ["apps/server/dist/main.js"], {
    env: {
      PATH: process.env.PATH,
      DATABASE_URL: targets.runtime,
      PORT: String(port),
      ENABLE_EVAL: "true",
    },
    stdio: "ignore",
  });
  const exited = once(child, "exit");
  try {
    let ready = false;
    const deadline = Date.now() + 5000;
    while (
      !ready &&
      Date.now() < deadline &&
      child.exitCode === null &&
      child.signalCode === null
    ) {
      try {
        const response = await fetch(`${base}/readyz`, { signal: AbortSignal.timeout(500) });
        ready = response.ok;
        await response.body?.cancel();
      } catch {
        // The child may still be starting.
      }
      if (!ready) await delay(50);
    }
    assert(ready, "Compiled server failed readiness");
    await run(base);
  } finally {
    child.kill("SIGTERM");
    const deadline = setTimeout(() => child.kill("SIGKILL"), 6000);
    try {
      const [exitCode] = await exited;
      assert.equal(exitCode, 0, "Compiled server did not exit cleanly");
    } finally {
      clearTimeout(deadline);
    }
  }
}
