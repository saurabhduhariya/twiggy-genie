import { createHash } from "node:crypto";
import { requireScope, withOwner } from "../auth/principal.ts";
import type { Principal } from "../auth/principal.ts";
import type { Pool, PoolClient } from "../db/pool.ts";
import { lockCart, lockConfirmations, invalidateConfirmations } from "../commerce/cart-state.ts";
import { assertPolicy, canonicalJson, loadLines, projectCart } from "../commerce/cart.ts";
import { ownerState } from "../commerce/owner-state.ts";
import { loadCartFacts } from "../commerce/catalogue.ts";
import { evaluateCandidate } from "../commerce/policy.ts";
import { effectiveLimits, toPaise } from "../commerce/eligibility.ts";
import { activeAddress } from "../profiles/service.ts";
import { Preview } from "../http/contracts.ts";
import { HttpError, unavailable } from "../http/errors.ts";

export const requiresExtra = (totalPaise: number) => totalPaise > 200000;
export const cartChanged = () =>
  new HttpError(409, "CART_CHANGED", "Cart or checkout facts changed");
export const snapshotHash = (snapshot: unknown) =>
  createHash("sha256").update(canonicalJson(snapshot)).digest();

// Caller holds owner, cart and applicable confirmation locks.
export async function checkoutState(
  client: PoolClient,
  principal: Pick<Principal, "userId">,
  cart: Awaited<ReturnType<typeof lockCart>>,
) {
  const lines = await loadLines(client, principal.userId, cart.id);
  if (!lines.length) throw new HttpError(409, "EMPTY_CART", "Cart is empty");
  const state = await ownerState(client, principal.userId);
  if (!state.profile?.addressId || !state.address)
    throw new HttpError(404, "PROFILE_REQUIRED", "Profile and delivery address required");
  const address = await activeAddress(client, principal.userId, state.profile.addressId);
  const facts = await loadCartFacts(
    client,
    lines.map((line) => line.dishId),
  );
  const evaluation = evaluateCandidate(
    { profile: state.profile, address: state.address, persisted: cart.limits },
    lines,
    facts,
  );
  assertPolicy(evaluation.violations, false);
  const priced = projectCart({ ...cart, evaluation });
  const restaurant = cart.restaurantId ? facts.restaurants.get(cart.restaurantId) : undefined;
  if (!restaurant || priced.etaMinutes === null) throw unavailable();
  const limits = effectiveLimits(state.profile, cart.limits);
  const { maxTotal, allergens, ...persisted } = cart.limits;
  const snapshot = {
    ownerId: principal.userId,
    cartId: cart.id,
    cartVersion: cart.version,
    profileVersion: state.profile.version,
    addressVersion: address.version,
    address,
    restaurant,
    lines: priced.items.map(({ dish, quantity }) => {
      const { eligible: _eligible, reasons: _reasons, etaMinutes: _eta, ...facts } = dish;
      return { dish: { ...facts, allergens: [...facts.allergens].sort() }, quantity };
    }),
    persisted: {
      ...persisted,
      ...(maxTotal === undefined ? {} : { budgetPaise: toPaise(maxTotal) }),
      ...(allergens === undefined ? {} : { allergens: [...allergens].sort() }),
    },
    constraints: {
      ...limits,
      allergens: [...limits.allergens].sort(),
      maxEtaMinutes: Number.isFinite(limits.maxEtaMinutes) ? limits.maxEtaMinutes : null,
    },
    totalPaise: priced.totalPaise,
    etaMinutes: priced.etaMinutes,
  };
  return { cart: priced, address, snapshot, hash: snapshotHash(snapshot) };
}

export function previewOrder(pool: Pool, principal: Principal, expectedVersion?: number) {
  requireScope(principal, "commerce");
  return withOwner(pool, principal, async (client) => {
    const cart = await lockCart(client, principal.userId);
    if (expectedVersion !== undefined && cart.version !== expectedVersion) throw cartChanged();
    await lockConfirmations(client, principal.userId, cart.id);
    const state = await checkoutState(client, principal, cart);
    await invalidateConfirmations(client, principal.userId, cart.id);
    // The table generates a cryptographically random UUID. One database instant
    // defines both the creation timestamp and the exact five-minute lifetime.
    const { rows } = await client.query<{ id: string; expires_at: Date }>(
      `WITH stamp AS (SELECT clock_timestamp() AS now)
       INSERT INTO twiggy.confirmations
       (user_id,cart_id,cart_version,profile_version,address_id,address_version,
        snapshot,hash,total_paise,channel,credential_id,created_at,expires_at)
       SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now,now+interval '5 minutes' FROM stamp
       RETURNING id,expires_at`,
      [
        principal.userId,
        cart.id,
        cart.version,
        state.snapshot.profileVersion,
        state.address.id,
        state.address.version,
        JSON.stringify(state.snapshot),
        state.hash,
        state.cart.totalPaise,
        principal.channel,
        principal.credentialId,
      ],
    );
    const issued = rows[0];
    if (!issued) throw unavailable();
    return Preview.parse({
      cart: state.cart,
      address: state.address,
      confirmationId: issued.id,
      expiresAt: issued.expires_at.toISOString(),
      requiresExtra: requiresExtra(state.cart.totalPaise),
    });
  });
}
