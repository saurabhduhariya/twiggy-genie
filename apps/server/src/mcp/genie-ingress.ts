import type { Principal } from "../auth/principal.ts";
import { withOwner } from "../auth/principal.ts";
import type { Pool } from "../db/pool.ts";
import { forbidden, HttpError } from "../http/errors.ts";

export type GenieIngress = { callId: string; seq: number };

export function admitGenieCall(
  pool: Pool,
  principal: Principal,
  ingress: GenieIngress,
  tool: string,
  args: unknown,
) {
  return withOwner(pool, principal, async (client) => {
    const turnId = principal.delegation?.turnId;
    if (!turnId) throw forbidden();
    if (tool === "cancel_order") {
      const orderId = (args as { order_id: string }).order_id;
      const result = await client.query(
        `SELECT 1 FROM twiggy.genie_approvals WHERE user_id=$1 AND turn_id=$2
         AND credential_id=$3 AND order_id=$4 AND stage='cancel'`,
        [principal.userId, turnId, principal.credentialId, orderId],
      );
      if (!result.rowCount) throw forbidden();
    }
    const inserted = await client.query(
      `INSERT INTO twiggy.calls(user_id,turn_id,id,seq,tool)
       VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
      [principal.userId, turnId, ingress.callId, ingress.seq, tool],
    );
    if (!inserted.rowCount)
      throw new HttpError(409, "TOOL_ALREADY_ACCEPTED", "Tool invocation already accepted");
  });
}

export async function finishGenieCall(
  pool: Pool,
  principal: Principal,
  ingress: GenieIngress,
  elapsedMs: number,
  code: string | null,
) {
  await pool.query(
    `UPDATE twiggy.calls SET elapsed_ms=$4,code=$5
     WHERE user_id=$1 AND turn_id=$2 AND id=$3 AND elapsed_ms IS NULL`,
    [principal.userId, principal.delegation?.turnId, ingress.callId, elapsedMs, code],
  );
}
