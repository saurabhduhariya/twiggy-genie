import type { PoolClient } from "../db/pool.ts";
import { Limits, Version } from "../http/contracts.ts";
import { conflict } from "../http/errors.ts";

export async function lockCart(client: PoolClient, userId: string) {
  const { rows } = await client.query<{
    id: string;
    version: string;
    restaurant_id: string | null;
    constraints: unknown;
  }>(`SELECT id,version,restaurant_id,constraints FROM twiggy.carts WHERE user_id=$1 FOR UPDATE`, [
    userId,
  ]);
  const row = rows[0];
  if (!row) throw new Error("Owner cart missing");
  return {
    id: row.id,
    version: Version.parse(Number(row.version)),
    restaurantId: row.restaurant_id,
    limits: Limits.parse(row.constraints),
  };
}

// Mutations lock applicable confirmations before taking catalogue share locks.
export async function lockConfirmations(client: PoolClient, userId: string, cartId: string) {
  await client.query(
    `SELECT id FROM twiggy.confirmations WHERE user_id=$1 AND cart_id=$2
     AND invalidated_at IS NULL AND consumed_at IS NULL ORDER BY id FOR UPDATE`,
    [userId, cartId],
  );
}

// Caller holds the owner and cart locks. Consumed history is never invalidated.
export async function invalidateConfirmations(client: PoolClient, userId: string, cartId: string) {
  await client.query(
    `UPDATE twiggy.confirmations SET invalidated_at=clock_timestamp()
     WHERE user_id=$1 AND cart_id=$2 AND invalidated_at IS NULL AND consumed_at IS NULL`,
    [userId, cartId],
  );
}

export async function bumpCart(
  client: PoolClient,
  userId: string,
  cartId: string,
  version: number,
) {
  const result = await client.query(
    "UPDATE twiggy.carts SET version=version+1 WHERE user_id=$1 AND id=$2 AND version=$3",
    [userId, cartId, version],
  );
  if (result.rowCount !== 1) throw conflict();
  await invalidateConfirmations(client, userId, cartId);
}
