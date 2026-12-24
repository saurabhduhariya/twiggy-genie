import type { Pool } from "../db/pool.ts";
import { transaction } from "../db/pool.ts";
import { advanceDue, databaseClock } from "../orders/history.ts";
import type { Clock, LifecycleOrder } from "../orders/history.ts";

const batchSize = 50;
const intervalMs = 1000;
const maxBackoffMs = 8000;

// The worker never acquires owner locks. It and cancellation serialize on the
// order row; cancellation may take owner -> order, but there is no reverse edge.
async function sweepBatch(pool: Pool, clock: Clock) {
  return transaction(pool, async (client) => {
    // PostgreSQL 17 bounds the entire in-flight transaction, including a
    // multi-order batch. The existing pool also bounds individual statements.
    await client.query("SET LOCAL transaction_timeout='10s'");
    const cutoff = await clock(client);
    const { rows } = await client.query<LifecycleOrder>(
      `SELECT id,user_id,status,duration_seconds FROM twiggy.orders
       WHERE next_due <= $1::timestamptz
       ORDER BY next_due,id LIMIT $2 FOR UPDATE SKIP LOCKED`,
      [cutoff, batchSize],
    );
    if (!rows.length) return 0;
    const now = await clock(client);
    for (const order of rows) await advanceDue(client, order, now);
    return rows.length;
  });
}

// Drain in separate committed batches. A competing worker's locked rows can
// be skipped until the next periodic sweep. Stop only between transactions.
export async function sweepDueOrders(
  pool: Pool,
  clock: Clock = databaseClock,
  stopping: () => boolean = () => false,
) {
  let count = 0;
  while (!stopping()) {
    const processed = await sweepBatch(pool, clock);
    count += processed;
    if (processed < batchSize) break;
  }
  return count;
}

export function startSimulator(pool: Pool, clock: Clock = databaseClock) {
  let stopping = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight: Promise<void>;
  let delay = intervalMs;
  async function run() {
    try {
      await sweepDueOrders(pool, clock, () => stopping);
      delay = intervalMs;
    } catch {
      // No row data, identifiers or database exception text are logged.
      console.error("Order simulator sweep failed; retrying");
      delay = Math.min(delay * 2, maxBackoffMs);
    }
    if (!stopping)
      timer = setTimeout(() => {
        inFlight = run();
      }, delay);
  }
  inFlight = run(); // immediate startup catch-up
  return {
    async stop() {
      stopping = true;
      clearTimeout(timer);
      await inFlight;
    },
  };
}
