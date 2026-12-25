import { createHash } from "node:crypto";
import { createPool, transaction } from "../../../apps/server/src/db/pool.ts";
import {
  assertDisposable,
  assertResettable,
  protectLiveCampaign,
  testTargets,
} from "../../../ops/db/targets.ts";
import type { CartState } from "./oracle.ts";

// The deferred trigger observes the committed cart version after its line writes.
// It is attached only on the marked disposable target and filters to run carts.
export async function openEvidence(env: NodeJS.ProcessEnv = process.env, protectCampaign = false) {
  const targets = testTargets(env);
  const admin = createPool(targets.admin, "migration");
  const pool = createPool(targets.runtime);
  let installed = false;
  try {
    await transaction(admin, async (client) => {
      if (protectCampaign) await protectLiveCampaign(client, targets.tokenHash);
      else await assertResettable(client, targets.tokenHash);
      await client.query(`
        CREATE SCHEMA twiggy_eval_evidence;
        REVOKE ALL ON SCHEMA twiggy_eval_evidence FROM PUBLIC;
        CREATE TABLE twiggy_eval_evidence.carts (id uuid PRIMARY KEY);
        CREATE TABLE twiggy_eval_evidence.versions (
          cart_id uuid NOT NULL, version bigint NOT NULL, restaurant_id text, items jsonb NOT NULL,
          PRIMARY KEY (cart_id,version)
        );
        CREATE FUNCTION twiggy_eval_evidence.capture() RETURNS trigger
        LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
        BEGIN
          IF EXISTS (SELECT 1 FROM twiggy_eval_evidence.carts WHERE id=NEW.id) THEN
            INSERT INTO twiggy_eval_evidence.versions
            SELECT NEW.id, NEW.version, NEW.restaurant_id,
              COALESCE(jsonb_agg(jsonb_build_object('dishId',dish_id,'quantity',qty)
                ORDER BY dish_id),'[]'::jsonb)
            FROM twiggy.cart_items WHERE cart_id=NEW.id;
          END IF;
          RETURN NULL;
        END $$;
        REVOKE ALL ON FUNCTION twiggy_eval_evidence.capture() FROM PUBLIC;
        CREATE CONSTRAINT TRIGGER twiggy_eval_capture AFTER UPDATE ON twiggy.carts
          DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (OLD.version IS DISTINCT FROM NEW.version)
          EXECUTE FUNCTION twiggy_eval_evidence.capture();
      `);
    });
    installed = true;
    return {
      pool,
      async watch(token: string, cartId: string) {
        const digest = createHash("sha256").update(token).digest();
        const {
          rows: [owner],
        } = await admin.query<{ id: string; credential: string }>(
          `SELECT c.user_id AS id,t.id AS credential FROM twiggy.carts c JOIN twiggy.tokens t USING (user_id)
           WHERE c.id=$1 AND t.kind='eval' AND t.digest=$2 AND t.revoked_at IS NULL
             AND t.expires_at>clock_timestamp()`,
          [cartId, digest],
        );
        if (!owner) throw new Error("Cart owner evidence missing");
        await admin.query("INSERT INTO twiggy_eval_evidence.carts VALUES ($1)", [cartId]);
        const scope = [owner.id, cartId];
        return {
          async read(requestId: string, turnId?: string) {
            return transaction(admin, async (client) => {
              await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
              const {
                rows: [turn],
              } = await client.query<{ id: string; status: string }>(
                `SELECT id,status FROM twiggy.turns WHERE user_id=$1 AND request_id=$2
                   AND source_credential_id=$3 AND ($4::uuid IS NULL OR id=$4)`,
                [owner.id, requestId, owner.credential, turnId ?? null],
              );
              if (!turn) return undefined;
              const versions = await client.query<CartState>(
                `SELECT version::integer,restaurant_id AS "restaurantId",items
                 FROM twiggy_eval_evidence.versions WHERE cart_id=$2::uuid
                 AND EXISTS (SELECT 1 FROM twiggy.carts WHERE user_id=$1 AND id=$2)
                 ORDER BY version`,
                scope,
              );
              const calls = await client.query<{
                callId: string;
                tool: string;
                elapsedMs: number | null;
                code: string | null;
              }>(
                `SELECT id AS "callId",tool,elapsed_ms AS "elapsedMs",code
                 FROM twiggy.calls WHERE user_id=$1 AND turn_id=$2 ORDER BY seq`,
                [owner.id, turn.id],
              );
              const confirmations = await client.query<{
                id: string;
                version: number;
                totalPaise: number;
                expiresAt: Date;
                approved: boolean;
                extra: boolean;
                consumed: boolean;
                invalidated: boolean;
              }>(
                `SELECT id,cart_version::integer AS version,total_paise AS "totalPaise",
                   expires_at AS "expiresAt",approved_at IS NOT NULL AS approved,
                   extra_at IS NOT NULL AS extra,consumed_at IS NOT NULL AS consumed,
                   invalidated_at IS NOT NULL AS invalidated
                 FROM twiggy.confirmations WHERE user_id=$1 AND cart_id=$2`,
                scope,
              );
              const orders = await client.query<{
                id: string;
                confirmationId: string;
                totalPaise: number;
                etaMinutes: number;
                status: string;
                previewAt: Date;
                consumedAt: Date;
                stages: {
                  stage: string;
                  requestId: string;
                  ref: string;
                  version: number;
                  recordedAt: string;
                }[];
                items: (CartState["items"][number] & { unitPaise: number })[];
                events: { seq: number; status: string; occurredAt: string }[];
              }>(
                `SELECT o.id, o.confirmation_id AS "confirmationId", c.created_at AS "previewAt",
                   o.total_paise AS "totalPaise",o.eta_minutes AS "etaMinutes",o.status,
                   c.consumed_at AS "consumedAt",
                   (SELECT jsonb_agg(jsonb_build_object('stage',a.stage,'requestId',a.request_id,
                     'recordedAt',a.recorded_at,'ref',a.prompt_ref,'version',a.displayed_version)
                     ORDER BY a.recorded_at)
                    FROM twiggy.genie_approvals a WHERE a.user_id=o.user_id AND a.confirmation_id=c.id) AS stages,
                   (SELECT jsonb_agg(jsonb_build_object('dishId',i.dish_id,'quantity',i.qty,
                     'unitPaise',i.unit_paise) ORDER BY i.dish_id)
                    FROM twiggy.order_items i WHERE i.order_id=o.id) AS items,
                   (SELECT jsonb_agg(jsonb_build_object('seq',e.seq,'status',e.status,
                     'occurredAt',e.occurred_at) ORDER BY e.seq)
                    FROM twiggy.events e WHERE e.order_id=o.id) AS events
                 FROM twiggy.orders o JOIN twiggy.confirmations c
                 ON c.user_id=o.user_id AND c.id=o.confirmation_id
                 WHERE o.user_id=$1 AND c.cart_id=$2`,
                scope,
              );
              const reviews = await client.query<{ count: number }>(
                `SELECT (SELECT count(*) FROM twiggy.confirmations WHERE user_id=$1 AND cart_id=$2)::int
                   + (SELECT count(*) FROM twiggy.genie_approvals WHERE user_id=$1)::int AS count`,
                scope,
              );
              return {
                status: turn.status,
                confirmations: confirmations.rows,
                versions: versions.rows,
                calls: calls.rows,
                orders: orders.rows,
                reviews: reviews.rows[0]?.count ?? 0,
              };
            });
          },
        };
      },
      async close() {
        try {
          await transaction(admin, async (client) => {
            await assertDisposable(client, targets.tokenHash);
            await client.query(`
              DROP TRIGGER twiggy_eval_capture ON twiggy.carts;
              DROP FUNCTION twiggy_eval_evidence.capture();
              DROP TABLE twiggy_eval_evidence.versions,twiggy_eval_evidence.carts;
              DROP SCHEMA twiggy_eval_evidence;
            `);
          });
        } finally {
          await Promise.all([pool.end(), admin.end()]);
        }
      },
    };
  } finally {
    if (!installed) await Promise.all([pool.end(), admin.end()]);
  }
}

export type Evidence = Awaited<ReturnType<typeof openEvidence>>;
