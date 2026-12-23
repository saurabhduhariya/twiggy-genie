import { requireScope, withOwner } from "../auth/principal.ts";
import type { Principal } from "../auth/principal.ts";
import { lockCart, lockConfirmations } from "../commerce/cart-state.ts";
import { ownerState } from "../commerce/owner-state.ts";
import type { Pool, PoolClient } from "../db/pool.ts";
import { forbidden, HttpError } from "../http/errors.ts";
import { activeAddress } from "../profiles/service.ts";
import { cartChanged, checkoutState, requiresExtra, snapshotHash } from "./preview.ts";

export type ApprovalStage = "first" | "extra";
type Confirmation = {
  id: string;
  cart_id: string;
  cart_version: string;
  profile_version: string;
  address_id: string;
  address_version: string;
  snapshot: unknown;
  hash: Buffer;
  total_paise: number;
  expired: boolean;
  invalidated_at: Date | null;
  approved_at: Date | null;
  extra_at: Date | null;
  consumed_at: Date | null;
};
export const confirmationExpired = () =>
  new HttpError(409, "CONFIRMATION_EXPIRED", "Confirmation expired");
const invalid = () => new HttpError(404, "CONFIRMATION_INVALID", "Confirmation not found");
const stageConflict = () =>
  new HttpError(409, "APPROVAL_STAGE_INVALID", "Approval stage is invalid");
export const highValueChallenge = () =>
  new HttpError(
    409,
    "HIGH_VALUE_CONFIRMATION_REQUIRED",
    "Separate high-value confirmation required",
  );

// Shared validation for stage recording and placement. Owner/credential
// revalidation takes place in withOwner before entering this operation.
export async function validateConfirmation(
  client: PoolClient,
  principal: Pick<Principal, "userId" | "channel" | "credentialId">,
  id: string,
) {
  const cart = await lockCart(client, principal.userId);
  await lockConfirmations(client, principal.userId, cart.id);
  const { rows } = await client.query<Confirmation>(
    `SELECT *,expires_at<=clock_timestamp() AS expired FROM twiggy.confirmations
     WHERE user_id=$1 AND id=$2 AND channel=$3 AND credential_id IS NOT DISTINCT FROM $4::uuid
     FOR UPDATE`,
    [principal.userId, id, principal.channel, principal.credentialId],
  );
  const confirmation = rows[0];
  if (!confirmation) throw invalid();
  if (confirmation.consumed_at)
    throw new HttpError(409, "CONFIRMATION_USED", "Confirmation already used");
  if (
    confirmation.invalidated_at ||
    confirmation.cart_id !== cart.id ||
    Number(confirmation.cart_version) !== cart.version
  )
    throw cartChanged();
  if (confirmation.expired) throw confirmationExpired();
  const { profile, address } = await ownerState(client, principal.userId);
  if (
    !profile ||
    !address ||
    profile.addressId !== confirmation.address_id ||
    profile.version !== Number(confirmation.profile_version)
  )
    throw cartChanged();
  const selected = await activeAddress(client, principal.userId, confirmation.address_id);
  if (selected.version !== Number(confirmation.address_version)) throw cartChanged();
  const current = await checkoutState(client, principal, cart);
  if (
    !confirmation.hash.equals(snapshotHash(confirmation.snapshot)) ||
    !confirmation.hash.equals(current.hash) ||
    confirmation.total_paise !== current.cart.totalPaise
  )
    throw cartChanged();
  // A catalogue lock can delay validation across the expiry boundary.
  const active = await client.query(
    "SELECT id FROM twiggy.confirmations WHERE user_id=$1 AND id=$2 AND expires_at>clock_timestamp()",
    [principal.userId, id],
  );
  if (active.rowCount !== 1) throw confirmationExpired();
  return { confirmation, current, cart };
}

// Call only after validating the authenticated event in the current owner transaction.
export async function recordStage(
  client: PoolClient,
  principal: Principal,
  confirmation: Confirmation,
  stage: ApprovalStage,
) {
  if (principal.channel !== "web" && principal.channel !== "delegated") throw forbidden();
  const extraRequired = requiresExtra(confirmation.total_paise);
  if (
    (stage === "first" && confirmation.approved_at) ||
    (stage === "extra" && (!extraRequired || !confirmation.approved_at || confirmation.extra_at))
  )
    throw stageConflict();
  const result = await client.query(
    `UPDATE twiggy.confirmations SET
      approved_at=CASE WHEN $3='first' THEN clock_timestamp() ELSE approved_at END,
      extra_at=CASE WHEN $3='extra' THEN clock_timestamp() ELSE extra_at END
     WHERE user_id=$1 AND id=$2 AND expires_at>clock_timestamp()
       AND consumed_at IS NULL AND invalidated_at IS NULL`,
    [principal.userId, confirmation.id, stage],
  );
  if (result.rowCount !== 1) throw confirmationExpired();
  return { stage, requiresExtra: extraRequired };
}

export function approveOrder(pool: Pool, principal: Principal, id: string, stage: ApprovalStage) {
  if (principal.channel !== "web") throw forbidden();
  requireScope(principal, "commerce");
  return withOwner(pool, principal, async (client) => {
    const { confirmation } = await validateConfirmation(client, principal, id);
    return recordStage(client, principal, confirmation, stage);
  });
}

// Host assertions cannot establish human presence. A first high-value call
// only records the challenge, even when the flag arrives prematurely.
// The caller must commit a challenge outcome before reporting its error.
export async function placementApproval(
  client: PoolClient,
  principal: Principal,
  confirmation: Confirmation,
  highValueConfirmed: boolean,
): Promise<"place" | "challenge"> {
  const extraRequired = requiresExtra(confirmation.total_paise);
  if (principal.channel === "web") {
    if (!confirmation.approved_at)
      throw new HttpError(409, "APPROVAL_REQUIRED", "Explicit approval required");
    if (extraRequired && !confirmation.extra_at) throw highValueChallenge();
    return "place";
  }
  if (principal.channel === "delegated") {
    if (!confirmation.approved_at)
      throw new HttpError(409, "APPROVAL_REQUIRED", "Explicit approval required");
    if (extraRequired && !confirmation.extra_at) throw highValueChallenge();
    const receipt = await client.query(
      `SELECT a.turn_id FROM twiggy.genie_approvals a
       JOIN twiggy.turns r ON (r.user_id,r.id)=(a.user_id,a.turn_id)
       WHERE a.user_id=$1 AND a.conversation_id=$2 AND a.turn_id=$3 AND a.credential_id=$4
         AND a.confirmation_id=$5 AND a.stage=$6 AND r.status='pending'
         AND r.lease_until>clock_timestamp() AND r.placement_confirmation_id=a.confirmation_id`,
      [
        principal.userId,
        principal.delegation?.conversationId,
        principal.delegation?.turnId,
        principal.credentialId,
        confirmation.id,
        extraRequired ? "extra" : "first",
      ],
    );
    if (receipt.rowCount !== 1)
      throw new HttpError(409, "APPROVAL_REQUIRED", "Explicit approval required");
    return "place";
  }
  if (principal.channel !== "eval" && principal.channel !== "external") throw forbidden();
  if (extraRequired && !confirmation.approved_at) {
    const result = await client.query(
      `UPDATE twiggy.confirmations SET approved_at=clock_timestamp()
       WHERE user_id=$1 AND id=$2 AND approved_at IS NULL
       AND consumed_at IS NULL AND invalidated_at IS NULL AND expires_at>clock_timestamp()`,
      [principal.userId, confirmation.id],
    );
    if (result.rowCount !== 1) throw confirmationExpired();
    return "challenge";
  }
  if (extraRequired && !highValueConfirmed) return "challenge";
  return "place";
}
