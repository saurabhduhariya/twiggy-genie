import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createPool, transaction } from "../../apps/server/src/db/pool.ts";
import { migrate } from "../../apps/server/src/db/migrate.ts";
import { mintEvaluationToken } from "../../apps/server/src/auth/eval.ts";
import { resolvePrincipal } from "../../apps/server/src/auth/principal.ts";
import { applyCartCommand } from "../../apps/server/src/commerce/cart.ts";
import { previewOrder } from "../../apps/server/src/orders/preview.ts";
import { placeOrder } from "../../apps/server/src/orders/checkout.ts";
import { cancelOrder, getOrder } from "../../apps/server/src/orders/history.ts";
import { startSimulator, sweepDueOrders } from "../../apps/server/src/worker/simulator.ts";
import { assertResettable, testTargets } from "../../ops/db/targets.ts";
import { createPrivateSchemas } from "../../ops/db/bootstrap.ts";
import { seed } from "../../packages/catalogue/src/index.ts";
import type { Principal } from "../../apps/server/src/auth/principal.ts";

const targets = testTargets();
const admin = createPool(targets.admin, "migration");
const migration = createPool(targets.migration, "migration");
const runtime = createPool(targets.runtime);
const competitor = createPool(targets.runtime);

beforeAll(async () => {
  await transaction(admin, async (client) => {
    await assertResettable(client, targets.tokenHash);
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
});
beforeEach(async () => {
  await transaction(admin, async (client) => {
    await assertResettable(client, targets.tokenHash);
    await client.query("TRUNCATE twiggy.users CASCADE");
  });
});
afterAll(async () => {
  await Promise.all([admin.end(), migration.end(), runtime.end(), competitor.end()]);
});

async function actor() {
  const { token } = await mintEvaluationToken(runtime, {
    city: "Bengaluru",
    diet: "veg",
    allergens: [],
    budget: 500,
  });
  return resolvePrincipal(runtime, undefined, token, "rest");
}
async function place(principal: Principal, demo = false) {
  await applyCartCommand(runtime, principal, { type: "add", dishId: "D0001", quantity: 1 });
  const p = await previewOrder(runtime, principal);
  return placeOrder(runtime, principal, p.confirmationId, false, demo);
}
async function at(id: string, seconds: number, micros = 0) {
  const { rows } = await migration.query<{ now: string }>(
    `SELECT to_char((placed_at+make_interval(secs=>$2::double precision)+$3::int*interval '1 microsecond') AT TIME ZONE 'UTC',
      'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS now FROM twiggy.orders WHERE id=$1`,
    [id, seconds, micros],
  );
  return rows[0]?.now ?? "";
}
async function persisted(id: string) {
  const { rows } = await migration.query(
    `SELECT status,duration_seconds,eta_minutes,next_due::text,
      (SELECT jsonb_agg(jsonb_build_object('seq',seq,'status',status,
        'occurredAt',to_char(occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        'recordedAt',to_char(recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) ORDER BY seq)
       FROM twiggy.events WHERE order_id=o.id) AS events
     FROM twiggy.orders o WHERE id=$1`,
    [id],
  );
  return rows[0];
}
const states = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];

it.each([false, true])(
  "uses exact persisted milestone boundaries across restarted sweep instances (demo=%s)",
  async (demo) => {
    const principal = await actor();
    const order = await place(principal, demo);
    const duration = demo ? 60 : order.etaMinutes * 60;
    const offsets = [
      Math.ceil(duration * 0.1),
      Math.ceil(duration * 0.25),
      Math.ceil(duration * 0.7),
      duration,
    ];
    expect(await persisted(order.id)).toMatchObject({
      duration_seconds: duration,
      eta_minutes: order.etaMinutes,
    });
    for (const [index, seconds] of offsets.entries()) {
      const early = await at(order.id, seconds, -1);
      const exact = await at(order.id, seconds);
      // Each invocation creates a fresh transaction and uses alternate independent pools.
      expect(await sweepDueOrders(index % 2 ? competitor : runtime, async () => early)).toBe(0);
      expect((await persisted(order.id)).status).toBe(states[index]);
      expect(await sweepDueOrders(index % 2 ? runtime : competitor, async () => exact)).toBe(1);
      const state = await persisted(order.id);
      expect(state.status).toBe(states[index + 1]);
      expect(state.events.map((e: { status: string }) => e.status)).toEqual(
        states.slice(0, index + 2),
      );
      expect(state.events.at(-1)).toMatchObject({
        seq: index + 2,
        occurredAt: exact,
        recordedAt: exact,
      });
      expect(await sweepDueOrders(runtime, async () => exact)).toBe(0);
    }
    expect((await persisted(order.id)).next_due).toBeNull();
    const terminal = await persisted(order.id);
    expect((await getOrder(runtime, principal, order.id)).etaMinutes).toBe(order.etaMinutes);
    expect(await sweepDueOrders(competitor, async () => at(order.id, duration + 1000))).toBe(0);
    expect(await persisted(order.id)).toEqual(terminal);
  },
);

it("startup catch-up persists all elapsed milestones and their distinct scheduled timestamps", async () => {
  const principal = await actor();
  const order = await place(principal, true);
  const now = await at(order.id, 95);
  const worker = startSimulator(runtime, async () => now);
  try {
    await vi.waitFor(async () => expect((await persisted(order.id)).status).toBe("DELIVERED"), {
      timeout: 3000,
    });
  } finally {
    await worker.stop();
  }
  const row = await persisted(order.id);
  expect(row.events.map((e: { status: string }) => e.status)).toEqual(states);
  for (const [index, offset] of [6, 15, 42, 60].entries()) {
    expect(row.events[index + 1]).toMatchObject({
      seq: index + 2,
      occurredAt: await at(order.id, offset),
      recordedAt: now,
    });
  }
  expect(row.next_due).toBeNull();
});

it("resumes after an intermediate milestone and drains over 50 due orders in separate transactions", async () => {
  const principal = await actor();
  const orders = [];
  for (let i = 0; i < 53; i++) orders.push(await place(principal, true));
  const first = orders[0];
  const last = orders.at(-1);
  if (!first || !last) throw new Error("Missing orders");
  await sweepDueOrders(runtime, async () => at(first.id, 7));
  expect((await persisted(first.id)).status).toBe("ACCEPTED");
  const now = await at(last.id, 61);
  expect(await sweepDueOrders(competitor, async () => now)).toBe(53);
  const { rows } = await migration.query(
    "SELECT count(*)::int AS count FROM twiggy.orders WHERE status='DELIVERED' AND next_due IS NULL",
  );
  expect(rows[0].count).toBe(53);
  expect(
    (await migration.query("SELECT count(*)::int AS count FROM twiggy.events")).rows[0].count,
  ).toBe(53 * 5);
  expect(await sweepDueOrders(runtime, async () => now)).toBe(0);
}, 20000);

it("multiple independent workers skip locked orders and cannot duplicate milestones", async () => {
  const principal = await actor();
  const first = await place(principal, true);
  const second = await place(principal, true);
  const now = await at(second.id, 61);
  const held = await migration.connect();
  try {
    await held.query("BEGIN");
    await held.query("SELECT id FROM twiggy.orders WHERE id=$1 FOR UPDATE", [first.id]);
    expect(await sweepDueOrders(competitor, async () => now)).toBe(1);
    expect((await persisted(first.id)).status).toBe("PLACED");
    expect((await persisted(second.id)).status).toBe("DELIVERED");
  } finally {
    await held.query("ROLLBACK");
    held.release();
  }
  const counts = await Promise.all([
    sweepDueOrders(runtime, async () => now),
    sweepDueOrders(competitor, async () => now),
  ]);
  expect(counts.reduce((a, b) => a + b, 0)).toBe(1);
  for (const o of [first, second])
    expect((await persisted(o.id)).events.map((e: { status: string }) => e.status)).toEqual(states);
});

it.each([6, 15])(
  "serializes worker and cancellation at exact %i-second boundary",
  async (seconds) => {
    const principal = await actor();
    const order = await place(principal, true);
    const now = await at(order.id, seconds);
    let sample = 0;
    let release: () => void = () => {};
    let locked: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const workerLocked = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const worker = sweepDueOrders(runtime, async () => {
      if (++sample === 2) {
        locked();
        await held;
      }
      return now;
    });
    await workerLocked;
    const cancel = cancelOrder(competitor, principal, order.id, async () => now);
    const settled = Promise.allSettled([worker, cancel]);
    try {
      await vi.waitFor(
        async () => {
          const { rows } = await admin.query(
            "SELECT count(*)::int AS count FROM pg_stat_activity WHERE usename='twiggy_runtime' AND wait_event_type='Lock' AND query LIKE 'SELECT id,user_id,status,total_paise%'",
          );
          expect(rows[0].count).toBe(1);
        },
        { timeout: 600, interval: 10 },
      );
    } finally {
      release();
    }
    const results = await settled;
    expect(results[0]?.status).toBe("fulfilled");
    if (seconds === 6) expect(results[1]?.status).toBe("fulfilled");
    else expect(results[1]).toMatchObject({ status: "rejected", reason: { code: "TOO_LATE" } });
    const row = await persisted(order.id);
    expect(row.events.map((e: { status: string }) => e.status)).toEqual(
      seconds === 6 ? ["PLACED", "ACCEPTED", "CANCELLED"] : states.slice(0, 3),
    );
    if (seconds === 6) {
      expect(row.next_due).toBeNull();
      expect(await sweepDueOrders(runtime, async () => at(order.id, 100))).toBe(0);
      expect(await persisted(order.id)).toEqual(row);
    }
  },
);

it("rolls back the entire batch when a subsequent event insert fails and recovers", async () => {
  const principal = await actor();
  const first = await place(principal, true);
  const second = await place(principal, true);
  const before = [await persisted(first.id), await persisted(second.id)];
  const now = await at(second.id, 61);
  await migration.query(`CREATE FUNCTION twiggy.fail_simulator() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.seq=2 AND NEW.order_id=(SELECT id FROM twiggy.orders ORDER BY placed_at DESC,id DESC LIMIT 1)
    THEN RAISE EXCEPTION 'injected simulator failure'; END IF; RETURN NEW; END $$;
    CREATE TRIGGER fail_simulator BEFORE INSERT ON twiggy.events FOR EACH ROW EXECUTE FUNCTION twiggy.fail_simulator()`);
  try {
    await expect(sweepDueOrders(runtime, async () => now)).rejects.toThrow();
    expect([await persisted(first.id), await persisted(second.id)]).toEqual(before);
  } finally {
    await migration.query(
      "DROP TRIGGER fail_simulator ON twiggy.events; DROP FUNCTION twiggy.fail_simulator()",
    );
  }
  expect(await sweepDueOrders(competitor, async () => now)).toBe(2);
  expect((await persisted(first.id)).events.map((e: { status: string }) => e.status)).toEqual(
    states,
  );
  expect((await persisted(second.id)).events.map((e: { status: string }) => e.status)).toEqual(
    states,
  );
});

it("recovers automatically after the database terminates a worker connection", async () => {
  const principal = await actor();
  const order = await place(principal, true);
  const now = await at(order.id, 61);
  let failed = false;
  const worker = startSimulator(runtime, async (client) => {
    if (!failed) {
      failed = true;
      const pid = (await client.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
      expect(
        (await admin.query("SELECT pg_terminate_backend($1) AS terminated", [pid])).rows[0]
          .terminated,
      ).toBe(true);
      await client.query("SELECT 1");
    }
    return now;
  });
  try {
    await vi.waitFor(async () => expect((await persisted(order.id)).status).toBe("DELIVERED"), {
      timeout: 6000,
      interval: 50,
    });
    expect(failed).toBe(true);
    expect((await persisted(order.id)).events.map((e: { status: string }) => e.status)).toEqual(
      states,
    );
  } finally {
    await worker.stop();
  }
}, 8000);

it("sweeps periodically without overlap and stops scheduling while waiting for in-flight work", async () => {
  const principal = await actor();
  const order = await place(principal, true);
  const accepted = await at(order.id, 6);
  const delivered = await at(order.id, 60);
  let now = accepted;
  let calls = 0;
  let release: () => void = () => {};
  let entered: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const secondSweep = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const worker = startSimulator(runtime, async () => {
    calls++;
    if (calls === 3) {
      entered();
      await held;
    }
    return now;
  });
  try {
    await vi.waitFor(async () => expect((await persisted(order.id)).status).toBe("ACCEPTED"));
    now = delivered;
    await secondSweep;
    await sleep(1100);
    expect(calls).toBe(3);
    let stopped = false;
    const stop = worker.stop().then(() => {
      stopped = true;
    });
    await sleep(30);
    expect(stopped).toBe(false);
    release();
    await stop;
    expect((await persisted(order.id)).status).toBe("DELIVERED");
    const finalCalls = calls;
    await sleep(1100);
    expect(calls).toBe(finalCalls);
  } finally {
    release();
    await worker.stop();
  }
}, 7000);
