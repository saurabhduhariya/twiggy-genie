import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { resolvePrincipal, withOwner } from "../auth/principal.ts";
import type { Pool } from "../db/pool.ts";
import { Address, Cart, Dish, Order, Preview, Restaurant } from "../http/contracts.ts";
import { unavailable } from "../http/errors.ts";
import { validateConfirmation } from "../orders/approval.ts";
import type { ToolData } from "./client.ts";
import type { DelegatedCredential } from "./credentials.ts";

function camelCase(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(camelCase);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      key.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase()),
      camelCase(entry),
    ]),
  );
}

export const cartView = (value: unknown) => Cart.parse(camelCase(value));
export const dishView = (value: unknown) => Dish.parse(camelCase(value));
export const restaurantView = (value: unknown) => Restaurant.parse(camelCase(value));

export function presentation(pool: Pool) {
  async function principal(credential: DelegatedCredential, turnId: string) {
    return resolvePrincipal(pool, undefined, credential.bearer, "mcp", turnId);
  }
  return {
    async preview(
      credential: DelegatedCredential,
      turnId: string,
      wire: ToolData<"preview_order">,
      verifiedMerchant: ReturnType<typeof Restaurant.parse>,
    ) {
      const actor = await principal(credential, turnId);
      return withOwner(pool, actor, async (client) => {
        const { current } = await validateConfirmation(client, actor, wire.confirmation_id);
        const cart = cartView(wire.cart);
        const { lat: _lat, lng: _lng, ...snapshotMerchant } = current.snapshot.restaurant;
        if (
          !isDeepStrictEqual(current.cart, cart) ||
          !isDeepStrictEqual(snapshotMerchant, verifiedMerchant) ||
          current.address.city !== wire.address.city ||
          current.address.simulated !== wire.address.simulated
        )
          throw unavailable();
        return Preview.parse({
          cart,
          address: current.address,
          confirmationId: wire.confirmation_id,
          expiresAt: wire.expires_at,
          requiresExtra: wire.requires_extra,
        });
      });
    },
    async order(credential: DelegatedCredential, turnId: string, wire: ToolData<"track_order">) {
      const actor = await principal(credential, turnId);
      return withOwner(pool, actor, async (client) => {
        const { rows } = await client.query<{ delivery: unknown; placed_at: Date }>(
          "SELECT delivery,placed_at FROM twiggy.orders WHERE user_id=$1 AND id=$2",
          [actor.userId, wire.id],
        );
        const row = rows[0];
        const delivery = Address.parse(row?.delivery);
        if (
          !row ||
          Date.parse(wire.placed_at) !== row.placed_at.getTime() ||
          delivery.city !== wire.delivery.city ||
          delivery.simulated !== wire.delivery.simulated
        )
          throw unavailable();
        const wireOrder = z.record(z.string(), z.unknown()).parse(camelCase(wire));
        return Order.parse({ ...wireOrder, delivery });
      });
    },
  };
}
