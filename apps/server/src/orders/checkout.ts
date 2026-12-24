import { requireScope, withOwner } from "../auth/principal.ts";
import type { Principal } from "../auth/principal.ts";
import type { Pool } from "../db/pool.ts";
import { invalidateConfirmations } from "../commerce/cart-state.ts";
import { Restaurant } from "../http/contracts.ts";
import { unavailable } from "../http/errors.ts";
import {
  confirmationExpired,
  highValueChallenge,
  placementApproval,
  validateConfirmation,
} from "./approval.ts";
import { requiresExtra } from "./preview.ts";
import { milestoneSeconds, readOrder } from "./history.ts";

export async function placeOrder(
  pool: Pool,
  principal: Principal,
  id: string,
  highValueConfirmed = false,
  demoClock = false,
) {
  requireScope(principal, "commerce");
  // PostgreSQL's serialization/deadlock SQLSTATEs establish an aborted
  // transaction. No connection/timeout/unknown commit failure is retried.
  for (let attempt = 0; ; attempt++) {
    try {
      const order = await withOwner(pool, principal, async (client) => {
        const { confirmation, current, cart } = await validateConfirmation(client, principal, id);
        const approval = await placementApproval(
          client,
          principal,
          confirmation,
          highValueConfirmed,
        );
        if (approval === "challenge") return null;
        const host = principal.channel === "external" || principal.channel === "eval";
        const { rows: consumed } = await client.query<{ placed_at: string }>(
          `WITH stamp AS (SELECT clock_timestamp() AS now)
           UPDATE twiggy.confirmations SET consumed_at=stamp.now,
             approved_at=CASE WHEN $3 THEN coalesce(approved_at,stamp.now) ELSE approved_at END,
             extra_at=CASE WHEN $4 THEN stamp.now ELSE extra_at END
           FROM stamp WHERE user_id=$1 AND id=$2 AND consumed_at IS NULL
             AND invalidated_at IS NULL AND expires_at>stamp.now
           RETURNING consumed_at::text AS placed_at`,
          [principal.userId, id, host, host && requiresExtra(current.cart.totalPaise)],
        );
        const placedAt = consumed[0]?.placed_at;
        if (!placedAt) throw confirmationExpired();
        const duration = demoClock ? 60 : current.snapshot.etaMinutes * 60;
        const { lat: _lat, lng: _lng, ...merchant } = current.snapshot.restaurant;
        const restaurant = Restaurant.parse(merchant);
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO twiggy.orders(user_id,confirmation_id,placed_at,total_paise,delivery,restaurant,
             eta_minutes,status,next_due,duration_seconds)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'PLACED',$3::timestamptz+make_interval(secs=>$8),$9)
           RETURNING id`,
          [
            principal.userId,
            id,
            placedAt,
            current.snapshot.totalPaise,
            JSON.stringify(current.address),
            JSON.stringify(restaurant),
            current.snapshot.etaMinutes,
            milestoneSeconds(duration, 10),
            duration,
          ],
        );
        const orderId = rows[0]?.id;
        if (!orderId) throw unavailable();
        for (const { dish, quantity } of current.snapshot.lines) {
          await client.query(
            `INSERT INTO twiggy.order_items(order_id,dish_id,name,qty,unit_paise,facts)
             VALUES ($1,$2,$3,$4,$5,$6)`,
            [orderId, dish.id, dish.name, quantity, dish.pricePaise, JSON.stringify(dish)],
          );
        }
        await client.query(
          `INSERT INTO twiggy.events(order_id,seq,status,occurred_at,recorded_at)
           VALUES ($1,1,'PLACED',$2,$2)`,
          [orderId, placedAt],
        );
        const deleted = await client.query(
          `DELETE FROM twiggy.cart_items i USING twiggy.carts c
           WHERE c.user_id=$1 AND c.id=$2 AND i.cart_id=c.id`,
          [principal.userId, cart.id],
        );
        if (deleted.rowCount !== current.snapshot.lines.length) throw unavailable();
        const cleared = await client.query(
          `UPDATE twiggy.carts SET restaurant_id=NULL,constraints='{}',version=version+1
           WHERE user_id=$1 AND id=$2 AND version=$3`,
          [principal.userId, cart.id, cart.version],
        );
        if (cleared.rowCount !== 1) throw unavailable();
        await invalidateConfirmations(client, principal.userId, cart.id);
        return readOrder(client, principal.userId, orderId);
      });
      // Intentional host challenge is a committed non-placement outcome.
      if (!order) throw highValueChallenge();
      return order;
    } catch (error) {
      const code = error instanceof Error && "code" in error ? error.code : undefined;
      if (attempt >= 2 || (code !== "40001" && code !== "40P01")) throw error;
    }
  }
}
