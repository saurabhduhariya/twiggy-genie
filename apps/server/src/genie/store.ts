import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { ChatActor } from "./actor.ts";
import { withOwner } from "../auth/principal.ts";
import type { Pool, PoolClient } from "../db/pool.ts";
import { ApiError, Id, Limits, chat } from "../http/contracts.ts";
import { HttpError, notFound, unavailable } from "../http/errors.ts";
import { validateConfirmation } from "../orders/approval.ts";
import type { CredentialVault } from "./credentials.ts";

export type TurnInput = ReturnType<typeof chat.TurnInput.parse>;
export type TurnView = ReturnType<typeof chat.TurnView.parse>;
export type Prompt = ReturnType<typeof chat.Prompt.parse>;
export type State = ReturnType<typeof chat.State.parse>;
export type Trace = ReturnType<typeof chat.ToolFinishedPayload.parse>;

const Context = z.strictObject({
  prompt: chat.Prompt.optional(),
  credentialId: Id.optional(),
  orderId: Id.optional(),
  recommendationLimits: Limits.optional(),
  pendingQuantity: z.int().min(1).max(50).optional(),
});
export type Context = z.infer<typeof Context>;
type Row = { id: string; version: string; state: State; context: unknown };
export type Turn = {
  id: string;
  input: TurnInput;
  conversationId: string;
  version: number;
  state: State;
  context: Context;
  deadline: number;
};
const Result = chat.TurnView.pick({ assistantText: true, error: true });
type Finish = z.infer<typeof Result> & {
  status: "done" | "failed" | "unknown";
  state: State;
  context: Context;
};
const operation = "chat.turn";
const stale = () => new HttpError(409, "TURN_STALE", "Turn is no longer active");

function stableState(state: State): State {
  if (state === "Tracking" || state === "CancelReview") return "Tracking";
  if (["Editing", "Review", "Extra", "Placing"].includes(state)) return "Editing";
  return "Ready";
}

export function sanitized(text: string) {
  return text
    .replace(/twig_(?:ext|eval|del)_[A-Za-z0-9_-]+/g, "[credential removed]")
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[credential removed]")
    .replace(/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi, "[reference removed]")
    .slice(0, 2000);
}

async function conversation(client: PoolClient, owner: string, id: string): Promise<Row> {
  const query = await client.query<Row>(
    "SELECT id,version,state,context FROM twiggy.conversations WHERE user_id=$1 AND id=$2",
    [owner, id],
  );
  const row = query.rows[0];
  if (!row) throw notFound();
  return row;
}

async function advance(
  client: PoolClient,
  owner: string,
  id: string,
  version: number,
  state: State,
  context: Context,
) {
  const confirm =
    context.prompt?.kind === "first" || context.prompt?.kind === "extra"
      ? context.prompt.preview.confirmationId
      : null;
  const changed = await client.query(
    `UPDATE twiggy.conversations SET state=$4,context=$5,confirmation_id=$6,
     version=version+1,updated_at=clock_timestamp() WHERE user_id=$1 AND id=$2 AND version=$3`,
    [owner, id, version, state, JSON.stringify(Context.parse(context)), confirm],
  );
  if (changed.rowCount !== 1) throw stale();
}

export function createTurnStore(pool: Pool, vault: CredentialVault, turnLeaseMs = 35_000) {
  if (!Number.isInteger(turnLeaseMs) || turnLeaseMs < 1 || turnLeaseMs > 68_000)
    throw new Error("Invalid Genie turn lease");
  async function reconcile(client: PoolClient, owner: string, row: Row) {
    const expired = await client.query<{ order_id: string | null }>(
      `UPDATE twiggy.turns t SET status='unknown',
         order_id=(SELECT o.id FROM twiggy.orders o WHERE o.user_id=t.user_id
           AND o.confirmation_id=t.placement_confirmation_id)
       WHERE t.user_id=$1 AND t.conversation_id=$2 AND t.status='pending'
         AND t.lease_until<=clock_timestamp() RETURNING order_id`,
      [owner, row.id],
    );
    const recovered = expired.rows[0];
    if (!recovered) return row;
    const previous = Context.parse(row.context);
    const orderId = recovered.order_id ?? previous.orderId;
    const state = orderId ? "Tracking" : stableState(row.state);
    const context = { orderId };
    await advance(client, owner, row.id, Number(row.version), state, context);
    return { ...row, version: String(Number(row.version) + 1), state, context } satisfies Row;
  }

  async function promptIsCurrent(client: PoolClient, owner: string, id: string, context: Context) {
    const prompt = context.prompt;
    let valid = true;
    if (prompt?.kind === "first" || prompt?.kind === "extra") {
      const binding = await client.query(
        `SELECT p.id FROM twiggy.confirmations p
         JOIN twiggy.tokens t ON (t.user_id,t.id)=(p.user_id,p.credential_id)
         JOIN twiggy.carts c ON (c.user_id,c.id)=(p.user_id,p.cart_id)
         JOIN twiggy.profiles f ON f.user_id=p.user_id
         JOIN twiggy.addresses a ON (a.user_id,a.id)=(p.user_id,p.address_id)
         WHERE p.user_id=$1 AND p.id=$2 AND p.credential_id=$3 AND t.conversation_id=$4
           AND p.expires_at>clock_timestamp() AND p.invalidated_at IS NULL AND p.consumed_at IS NULL
           AND t.expires_at>clock_timestamp() AND t.revoked_at IS NULL
           AND (p.approved_at IS NOT NULL)=($5='extra') AND p.extra_at IS NULL
           AND p.cart_version=c.version AND p.profile_version=f.version
           AND p.address_version=a.version AND f.address_id=a.id AND a.archived_at IS NULL`,
        [owner, prompt.preview.confirmationId, context.credentialId, id, prompt.kind],
      );
      valid = Boolean(
        context.credentialId && binding.rowCount && vault.has(owner, id, context.credentialId),
      );
      if (valid && context.credentialId) {
        try {
          await validateConfirmation(
            client,
            {
              userId: owner,
              channel: "delegated",
              credentialId: context.credentialId,
            },
            prompt.preview.confirmationId,
          );
        } catch (error) {
          if (!(error instanceof HttpError)) throw error;
          valid = false;
        }
      }
    } else if (prompt?.kind === "recommend") {
      const current = await client.query(
        "SELECT id FROM twiggy.carts WHERE user_id=$1 AND version=$2",
        [owner, prompt.cartVersion],
      );
      valid = Boolean(current.rowCount);
    } else if (prompt?.kind === "cancel") {
      const current = await client.query(
        "SELECT id FROM twiggy.orders WHERE user_id=$1 AND id=$2 AND status IN ('PLACED','ACCEPTED')",
        [owner, prompt.orderId],
      );
      valid = Boolean(current.rowCount);
    }
    return valid;
  }

  async function activePrompt(client: PoolClient, owner: string, row: Row) {
    const context = Context.parse(row.context);
    if (await promptIsCurrent(client, owner, row.id, context)) return row;
    const state = stableState(row.state);
    const next = { orderId: context.orderId };
    const version = Number(row.version) + 1;
    await advance(client, owner, row.id, version - 1, state, next);
    return { ...row, version: String(version), state, context: next };
  }

  async function pending(client: PoolClient, owner: string, id: string) {
    const active = await client.query(
      "SELECT id FROM twiggy.turns WHERE user_id=$1 AND conversation_id=$2 AND status='pending'",
      [owner, id],
    );
    return Boolean(active.rowCount);
  }

  return {
    async reserve(actor: ChatActor, input: TurnInput): Promise<Turn> {
      const hash = createHash("sha256").update(JSON.stringify(input)).digest();
      const result = await withOwner(pool, actor, async (client) => {
        const duplicate = await client.query<{ request_hash: Buffer }>(
          "SELECT request_hash FROM twiggy.turns WHERE user_id=$1 AND request_id=$2",
          [actor.userId, input.requestId],
        );
        if (duplicate.rows[0]) {
          return duplicate.rows[0].request_hash.equals(hash)
            ? new HttpError(409, "TURN_ALREADY_ACCEPTED", "Turn already accepted")
            : new HttpError(409, "KEY_REUSED", "Request ID already used for different input");
        }
        const conversationId = input.conversationId ?? randomUUID();
        if (!input.conversationId)
          await client.query("INSERT INTO twiggy.conversations(id,user_id) VALUES ($1,$2)", [
            conversationId,
            actor.userId,
          ]);
        let row = await reconcile(
          client,
          actor.userId,
          await conversation(client, actor.userId, conversationId),
        );
        if (await pending(client, actor.userId, conversationId))
          return new HttpError(409, "TURN_BUSY", "Conversation already has a pending turn", true);
        row = await activePrompt(client, actor.userId, row);
        const version = Number(row.version);
        const context = Context.parse(row.context);
        if (input.conversationId && input.expectedVersion !== version)
          return new HttpError(409, "VERSION_CONFLICT", "Conversation version changed");
        if (input.replyTo !== context.prompt?.ref)
          return new HttpError(409, "PROMPT_CHANGED", "Prompt is no longer active");
        const id = randomUUID();
        const stamp = await client.query<{ lease_until: Date }>(
          `INSERT INTO twiggy.turns
           (id,user_id,conversation_id,request_id,request_hash,input,action,base_version,created_at,lease_until,source_credential_id)
           SELECT $1,$2,$3,$4,$5,$6,$7,$8,stamp,
             least(stamp+$11::int*interval '1 millisecond',$9::timestamptz),$10
           FROM (SELECT clock_timestamp() AS stamp) time WHERE $9::timestamptz>stamp RETURNING lease_until`,
          [
            id,
            actor.userId,
            conversationId,
            input.requestId,
            hash,
            sanitized(input.text),
            input.action ?? null,
            version,
            new Date(actor.expiresAt),
            actor.credentialId,
            turnLeaseMs,
          ],
        );
        const accepted = stamp.rows[0];
        if (!accepted) throw stale();
        await client.query(
          `INSERT INTO twiggy.receipts(user_id,operation,key,request_hash,result,expires_at)
           VALUES ($1,$2,$3,$4,$5,'infinity')`,
          [actor.userId, operation, input.requestId, hash, { conversationId, turnId: id }],
        );
        return {
          id,
          conversationId,
          input,
          version,
          state: row.state,
          context,
          deadline: accepted.lease_until.getTime(),
        };
      });
      if (result instanceof HttpError) throw result;
      return result;
    },

    assertActive(actor: ChatActor, turn: Turn, credentialId?: string) {
      return withOwner(pool, actor, async (client) => {
        const active = await client.query(
          `SELECT r.id FROM twiggy.turns r
           JOIN twiggy.conversations c ON (c.user_id,c.id)=(r.user_id,r.conversation_id)
           LEFT JOIN twiggy.tokens t ON (t.user_id,t.conversation_id,t.id)=
             (r.user_id,r.conversation_id,r.credential_id)
           WHERE r.user_id=$1 AND r.id=$2 AND r.status='pending' AND r.lease_until>clock_timestamp()
             AND r.base_version=c.version AND r.base_version=$3
             AND ($4::uuid IS NULL OR (t.id=$4 AND t.revoked_at IS NULL AND t.expires_at>clock_timestamp()))`,
          [actor.userId, turn.id, turn.version, credentialId ?? null],
        );
        if (!active.rowCount) throw stale();
      });
    },

    trace(actor: ChatActor, turn: Turn, callId: string) {
      return withOwner(pool, actor, async (client) => {
        const { rows } = await client.query<{
          id: string;
          tool: string;
          elapsed_ms: number | null;
          code: string | null;
        }>(
          "SELECT id,tool,elapsed_ms,code FROM twiggy.calls WHERE user_id=$1 AND turn_id=$2 AND id=$3",
          [actor.userId, turn.id, callId],
        );
        return rows[0];
      });
    },

    finish(actor: ChatActor, turn: Turn, finish: Finish) {
      return withOwner(pool, actor, async (client) => {
        const valid = await promptIsCurrent(
          client,
          actor.userId,
          turn.conversationId,
          finish.context,
        );
        const finalized: Finish = valid
          ? finish
          : {
              ...finish,
              status: "failed",
              state: finish.context.orderId ? "Tracking" : "Editing",
              context: { orderId: finish.context.orderId },
              error: publicTurnError(
                new HttpError(409, "CART_CHANGED", "Review is no longer current"),
                turn.input.requestId,
              ),
            };
        const status = await client.query<{ order_id: string | null }>(
          `UPDATE twiggy.turns AS r SET status=$3,result=$4,order_id=coalesce(
            (SELECT o.id FROM twiggy.orders o WHERE o.user_id=r.user_id AND o.confirmation_id=r.placement_confirmation_id),
            $5::uuid)
           WHERE user_id=$1 AND id=$2 AND status='pending' AND lease_until>clock_timestamp()
           RETURNING order_id`,
          [
            actor.userId,
            turn.id,
            finalized.status,
            Result.parse({ assistantText: finalized.assistantText, error: finalized.error }),
            finalized.context.orderId ?? null,
          ],
        );
        const updated = status.rows[0];
        if (!updated) throw stale();
        if (updated.order_id && finalized.status === "unknown") {
          finalized.context = { orderId: updated.order_id };
          finalized.state = "Tracking";
        }
        await advance(
          client,
          actor.userId,
          turn.conversationId,
          turn.version,
          finalized.state,
          finalized.context,
        );
        return finalized;
      });
    },

    discardUnsentReview(actor: ChatActor, turn: Turn, ref: string) {
      return withOwner(pool, actor, async (client) => {
        const row = await conversation(client, actor.userId, turn.conversationId);
        const current = Context.parse(row.context);
        if (
          Number(row.version) !== turn.version + 1 ||
          current.prompt?.ref !== ref ||
          (await pending(client, actor.userId, row.id))
        )
          return;
        await advance(client, actor.userId, row.id, Number(row.version), stableState(row.state), {
          orderId: current.orderId,
        });
      });
    },

    lookup(actor: ChatActor, requestId: string) {
      return withOwner(pool, actor, async (client) => {
        const result = await client.query<{ result: unknown }>(
          "SELECT result FROM twiggy.receipts WHERE user_id=$1 AND operation=$2 AND key=$3",
          [actor.userId, operation, requestId],
        );
        if (!result.rows[0]) throw notFound();
        return chat.Lookup.parse(result.rows[0].result);
      });
    },

    get(actor: ChatActor, id: string) {
      return withOwner(pool, actor, async (client) => {
        let row = await reconcile(
          client,
          actor.userId,
          await conversation(client, actor.userId, id),
        );
        const busy = await pending(client, actor.userId, id);
        if (!busy) row = await activePrompt(client, actor.userId, row);
        const turns = await client.query<{
          id: string;
          request_id: string;
          input: string;
          action: unknown;
          status: string;
          result: unknown;
          order_id: string | null;
          traces: unknown;
        }>(
          `SELECT r.*,coalesce((SELECT jsonb_agg(jsonb_build_object(
            'callId',c.id,'tool',c.tool,'elapsedMs',c.elapsed_ms,'ok',c.code IS NULL,
            'code',c.code,'summary',CASE WHEN c.code IS NULL THEN 'Tool completed' ELSE 'Tool rejected the request' END
          ) ORDER BY c.seq) FROM twiggy.calls c
          WHERE c.user_id=r.user_id AND c.turn_id=r.id AND c.elapsed_ms IS NOT NULL),'[]') AS traces
          FROM twiggy.turns r WHERE r.user_id=$1 AND r.conversation_id=$2
          ORDER BY r.created_at DESC,r.id DESC LIMIT 24`,
          [actor.userId, id],
        );
        const context = Context.parse(row.context);
        return chat.Conversation.parse({
          conversationId: id,
          version: Number(row.version),
          state: row.state,
          prompt: busy ? null : (context.prompt ?? null),
          turns: turns.rows.reverse().map((t) => ({
            turnId: t.id,
            requestId: t.request_id,
            text: t.input,
            action: t.action,
            status: t.status,
            ...Result.parse(t.result ?? { assistantText: "", error: null }),
            orderId: t.order_id,
            traces: t.traces,
          })),
        });
      });
    },
  };
}

export type TurnStore = ReturnType<typeof createTurnStore>;
export function publicTurnError(error: unknown, requestId: string) {
  const failure = error instanceof HttpError ? error : unavailable();
  return ApiError.parse({
    error: {
      code: failure.code,
      message: failure.message,
      retryable: failure.retryable,
      requestId,
    },
  });
}
