import { z } from "zod";
import { requireScope, withOwner } from "../auth/principal.ts";
import type { Principal } from "../auth/principal.ts";
import type { Pool, PoolClient } from "../db/pool.ts";
import { Id, Order, OrderPage, OrderQuery, StatusEvent, type Status } from "../http/contracts.ts";
import { HttpError, notFound, unavailable } from "../http/errors.ts";

// Preserve PostgreSQL microseconds for pagination and exact lifecycle cutoffs.
const timeFormat = 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"';
const placedAt = `to_char(placed_at AT TIME ZONE 'UTC','${timeFormat}')`;
const columns = `id,user_id,status,total_paise,delivery,restaurant,eta_minutes,
  ${placedAt} AS placed_at,duration_seconds`;
export type LifecycleOrder = {
  id: string;
  user_id: string;
  status: Status;
  duration_seconds: number;
};
export type OrderRow = LifecycleOrder & {
  total_paise: number;
  delivery: unknown;
  restaurant: unknown;
  eta_minutes: number;
  placed_at: string;
};
export type Clock = (client: PoolClient) => Promise<string>;
export const databaseClock: Clock = async (client) => {
  const { rows } = await client.query<{ now: string }>(
    `SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC','${timeFormat}') AS now`,
  );
  if (!rows[0]) throw unavailable();
  return rows[0].now;
};

async function ownedOrder(client: PoolClient, userId: string, id: string, lock = false) {
  const { rows } = await client.query<OrderRow>(
    `SELECT ${columns} FROM twiggy.orders WHERE user_id=$1 AND id=$2 ${lock ? "FOR UPDATE" : ""}`,
    [userId, id],
  );
  if (!rows[0]) throw notFound();
  return rows[0];
}

// One statement reads the owner-scoped status and durable event prefix from
// the same PostgreSQL snapshot, even while a simulator transaction commits.
export async function readOrderTimeline(client: PoolClient, userId: string, id: string) {
  const { rows } = await client.query<{ status: Status; events: unknown }>(
    `SELECT o.status, coalesce(jsonb_agg(jsonb_build_object('seq',e.seq,'status',e.status,
       'occurredAt',to_char(e.occurred_at AT TIME ZONE 'UTC','${timeFormat}')) ORDER BY e.seq)
       FILTER (WHERE e.seq IS NOT NULL),'[]'::jsonb) AS events
     FROM twiggy.orders o LEFT JOIN twiggy.events e ON e.order_id=o.id
     WHERE o.user_id=$1 AND o.id=$2 GROUP BY o.status`,
    [userId, id],
  );
  const row = rows[0];
  if (!row) throw notFound();
  const events = StatusEvent.array().min(1).parse(row.events);
  if (
    events.some((event, index) => event.seq !== index + 1) ||
    events.at(-1)?.status !== row.status
  )
    throw unavailable();
  return { status: row.status, events };
}

async function projectOrder(client: PoolClient, row: OrderRow) {
  const { rows: items } = await client.query(
    `SELECT i.dish_id AS "dishId",i.name,i.qty AS quantity,i.unit_paise AS "unitPaise"
     FROM twiggy.order_items i JOIN twiggy.orders o ON o.id=i.order_id
     WHERE o.user_id=$1 AND o.id=$2 ORDER BY i.dish_id`,
    [row.user_id, row.id],
  );
  const timeline = await readOrderTimeline(client, row.user_id, row.id);
  return Order.parse({
    id: row.id,
    status: timeline.status,
    items,
    totalPaise: row.total_paise,
    restaurant: row.restaurant,
    delivery: row.delivery,
    etaMinutes: row.eta_minutes,
    placedAt: row.placed_at,
    events: timeline.events,
  });
}
export async function readOrder(client: PoolClient, userId: string, id: string) {
  return projectOrder(client, await ownedOrder(client, userId, id));
}
export function getOrder(pool: Pool, principal: Principal, id: string) {
  requireScope(principal, "commerce");
  return withOwner(pool, principal, (client) => readOrder(client, principal.userId, id));
}

const cursorSchema = z.tuple([z.iso.datetime({ precision: 6 }), Id]);
function decodeCursor(cursor: string) {
  try {
    if (cursor.length > 200 || !/^[A-Za-z0-9_-]+$/.test(cursor)) throw new Error();
    const decoded = Buffer.from(cursor, "base64url");
    if (decoded.toString("base64url") !== cursor) throw new Error();
    const value = cursorSchema.parse(JSON.parse(decoded.toString("utf8")));
    if (Buffer.from(JSON.stringify(value)).toString("base64url") !== cursor) throw new Error();
    return value;
  } catch {
    throw new HttpError(400, "INVALID_REQUEST", "Invalid order cursor");
  }
}
export function listOrders(
  pool: Pool,
  principal: Principal,
  input: ReturnType<typeof OrderQuery.parse>,
) {
  requireScope(principal, "commerce");
  const { limit = 20, cursor } = OrderQuery.parse(input);
  const [afterTime, afterId] = cursor ? decodeCursor(cursor) : [null, null];
  return withOwner(pool, principal, async (client) => {
    const { rows } = await client.query<OrderRow>(
      `SELECT ${columns} FROM twiggy.orders WHERE user_id=$1
       AND ($2::timestamptz IS NULL OR (placed_at,id)<($2::timestamptz,$3::uuid))
       ORDER BY placed_at DESC,id DESC LIMIT $4`,
      [principal.userId, afterTime, afterId, limit + 1],
    );
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    const orders = [];
    for (const row of page) orders.push(await projectOrder(client, row));
    return OrderPage.parse({
      orders,
      nextCursor:
        rows.length > limit && last
          ? Buffer.from(JSON.stringify([last.placed_at, last.id])).toString("base64url")
          : null,
    });
  });
}

const milestones = [
  { status: "ACCEPTED", fraction: 10 },
  { status: "PREPARING", fraction: 25 },
  { status: "OUT_FOR_DELIVERY", fraction: 70 },
  { status: "DELIVERED", fraction: 100 },
] as const;
export const milestoneSeconds = (duration: number, percent: number) =>
  Math.ceil((duration * percent) / 100);

// Caller holds the order's row lock. Persist scheduled occurred_at and the
// single catch-up instant as recorded_at. Shared by cancellation and the worker.
export async function advanceDue(
  client: PoolClient,
  order: LifecycleOrder,
  now: string,
): Promise<Status> {
  if (order.status === "CANCELLED" || order.status === "DELIVERED") return order.status;
  const start =
    order.status === "PLACED"
      ? 0
      : milestones.findIndex((milestone) => milestone.status === order.status) + 1;
  const pending = milestones.slice(start);
  const offsets = pending.map((milestone) =>
    milestoneSeconds(order.duration_seconds, milestone.fraction),
  );
  const { rows } = await client.query<{ consistent: boolean; elapsed: number }>(
    `SELECT next_due=placed_at+make_interval(secs=>$4) AS consistent,
       (SELECT count(*)::int FROM unnest($5::integer[]) AS step(seconds)
        WHERE placed_at+make_interval(secs=>step.seconds)<=$3::timestamptz) AS elapsed
     FROM twiggy.orders WHERE user_id=$1 AND id=$2 AND status=$6`,
    [order.user_id, order.id, now, offsets[0], offsets, order.status],
  );
  const due = rows[0];
  if (!due?.consistent) throw unavailable();
  if (!due.elapsed) return order.status;
  const elapsed = pending.slice(0, due.elapsed);
  const final = elapsed.at(-1);
  if (!final) throw unavailable();
  // One row update per catch-up avoids a PostgreSQL tuple-lock cycle when a
  // cancellation waits on the original tuple while the worker advances more
  // than one edge. Every intermediate event is still inserted atomically.
  const updated = await client.query(
    `UPDATE twiggy.orders SET status=$4,
       next_due=CASE WHEN $5::integer IS NULL THEN NULL ELSE placed_at+make_interval(secs=>$5) END
     WHERE user_id=$1 AND id=$2 AND status=$3 AND next_due<=$6::timestamptz RETURNING id`,
    [order.user_id, order.id, order.status, final.status, offsets[due.elapsed] ?? null, now],
  );
  if (updated.rowCount !== 1) throw unavailable();
  const inserted = await client.query(
    `INSERT INTO twiggy.events(order_id,seq,status,occurred_at,recorded_at)
     SELECT o.id,$3+step.ordinality::int,step.status,
       o.placed_at+make_interval(secs=>step.seconds),$4::timestamptz
     FROM twiggy.orders o CROSS JOIN unnest($5::text[],$6::integer[]) WITH ORDINALITY AS step(status,seconds,ordinality)
     WHERE o.user_id=$1 AND o.id=$2 ORDER BY step.ordinality`,
    [
      order.user_id,
      order.id,
      start + 1,
      now,
      elapsed.map((m) => m.status),
      offsets.slice(0, due.elapsed),
    ],
  );
  if (inserted.rowCount !== elapsed.length) throw unavailable();
  return final.status;
}

export async function cancelOrder(
  pool: Pool,
  principal: Principal,
  id: string,
  clock: Clock = databaseClock,
) {
  requireScope(principal, "commerce");
  const outcome = await withOwner(pool, principal, async (client) => {
    const order = await ownedOrder(client, principal.userId, id, true);
    const now = await clock(client);
    const status = await advanceDue(client, order, now);
    if (status === "CANCELLED") return readOrder(client, principal.userId, id);
    if (status !== "PLACED" && status !== "ACCEPTED") {
      await readOrder(client, principal.userId, id);
      return null;
    }
    const updated = await client.query(
      `UPDATE twiggy.orders SET status='CANCELLED',next_due=NULL
       WHERE user_id=$1 AND id=$2 AND status=$3`,
      [principal.userId, id, status],
    );
    if (updated.rowCount !== 1) throw unavailable();
    await client.query(
      `INSERT INTO twiggy.events(order_id,seq,status,occurred_at,recorded_at)
       VALUES ($1,$2,'CANCELLED',$3,$3)`,
      [id, status === "PLACED" ? 2 : 3, now],
    );
    return readOrder(client, principal.userId, id);
  });
  if (!outcome) throw new HttpError(409, "TOO_LATE", "Order preparation has begun");
  return outcome;
}
