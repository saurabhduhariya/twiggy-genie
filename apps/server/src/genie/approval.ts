import { resolvePrincipal, withOwner } from "../auth/principal.ts";
import type { Principal } from "../auth/principal.ts";
import type { Pool } from "../db/pool.ts";
import { chat } from "../http/contracts.ts";
import { HttpError } from "../http/errors.ts";
import { recordStage, validateConfirmation } from "../orders/approval.ts";
import type { DelegatedCredential } from "./credentials.ts";
import type { Turn } from "./store.ts";

export function isAffirmative(text: string): boolean {
  return /^(yes|confirm|yes please|yes, please)[.!]?$/i.test(text.trim());
}

const stageInvalid = () =>
  new HttpError(409, "APPROVAL_STAGE_INVALID", "Approval prompt is no longer active");

export function approvalController(pool: Pool) {
  return async function approve(
    actor: Principal,
    turn: Turn,
    credential: DelegatedCredential,
    stage: "first" | "extra" | "cancel",
  ) {
    const expectedKind = stage === "cancel" ? "confirmCancel" : stage;
    if (
      turn.input.action ? turn.input.action.kind !== expectedKind : !isAffirmative(turn.input.text)
    )
      throw stageInvalid();
    const delegated = await resolvePrincipal(pool, undefined, credential.bearer, "mcp", turn.id);
    if (
      delegated.userId !== actor.userId ||
      delegated.delegation?.conversationId !== turn.conversationId
    )
      throw stageInvalid();
    return withOwner(pool, delegated, async (client) => {
      const { rows } = await client.query<{
        context: { prompt?: unknown; credentialId?: string };
        confirmation_id: string | null;
      }>(
        `SELECT c.context,c.confirmation_id FROM twiggy.conversations c
         JOIN twiggy.turns r ON (r.user_id,r.conversation_id)=(c.user_id,c.id)
         WHERE c.user_id=$1 AND c.id=$2 AND c.version=$3 AND r.id=$4 AND r.request_id=$5
           AND r.base_version=c.version AND r.status='pending' AND r.lease_until>clock_timestamp()`,
        [
          actor.userId,
          turn.conversationId,
          turn.input.expectedVersion,
          turn.id,
          turn.input.requestId,
        ],
      );
      const current = rows[0];
      const prompt = chat.Prompt.safeParse(current?.context.prompt);
      if (
        !current ||
        !prompt.success ||
        prompt.data.kind !== stage ||
        prompt.data.ref !== turn.input.replyTo
      )
        throw stageInvalid();
      const confirmationId = current.confirmation_id;
      let placement = false;
      if (prompt.data.kind !== "cancel") {
        if (
          credential.id !== current.context.credentialId ||
          confirmationId !== prompt.data.preview.confirmationId
        )
          throw stageInvalid();
        const validated = await validateConfirmation(client, delegated, confirmationId);
        const approval = await recordStage(
          client,
          delegated,
          validated.confirmation,
          prompt.data.kind,
        );
        placement = !approval.requiresExtra || stage === "extra";
      }
      const receipt = await client.query(
        `INSERT INTO twiggy.genie_approvals
         (user_id,conversation_id,turn_id,request_id,credential_id,confirmation_id,order_id,stage,prompt_ref,displayed_version)
         SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10 FROM twiggy.turns
         WHERE user_id=$1 AND id=$3 AND status='pending' AND lease_until>clock_timestamp()
         ON CONFLICT DO NOTHING`,
        [
          actor.userId,
          turn.conversationId,
          turn.id,
          turn.input.requestId,
          credential.id,
          confirmationId,
          prompt.data.kind === "cancel" ? prompt.data.orderId : null,
          stage,
          prompt.data.ref,
          turn.version,
        ],
      );
      if (!receipt.rowCount) throw stageInvalid();
      if (placement) {
        await client.query(
          "UPDATE twiggy.turns SET placement_confirmation_id=$3 WHERE user_id=$1 AND id=$2",
          [actor.userId, turn.id, confirmationId],
        );
        await client.query(
          "UPDATE twiggy.conversations SET state='Placing' WHERE user_id=$1 AND id=$2 AND version=$3",
          [actor.userId, turn.conversationId, turn.version],
        );
      }
      return prompt.data;
    });
  };
}
