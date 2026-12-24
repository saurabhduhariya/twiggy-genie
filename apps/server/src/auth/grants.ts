import { randomBytes } from "node:crypto";
import type { Pool, PoolClient } from "../db/pool.ts";
import { Grant, IssuedGrant } from "../http/contracts.ts";
import { notFound } from "../http/errors.ts";
import { digestToken, requireScope, tokenPrefixes, withOwner } from "./principal.ts";
import type { Principal } from "./principal.ts";

type GrantRow = { id: string; expires_at: Date };
const projectGrant = (row: GrantRow) =>
  Grant.parse({ id: row.id, expiresAt: row.expires_at.toISOString() });

export function listGrants(pool: Pool, principal: Principal) {
  requireScope(principal, "grants:manage");
  return withOwner(pool, principal, async (client) => {
    const { rows } = await client.query<GrantRow>(
      "SELECT id,expires_at FROM twiggy.tokens WHERE user_id=$1 AND kind='external' AND revoked_at IS NULL AND expires_at>clock_timestamp() ORDER BY issued_at,id",
      [principal.userId],
    );
    return { tokens: rows.map(projectGrant) };
  });
}

export function issueGrant(pool: Pool, principal: Principal) {
  requireScope(principal, "grants:manage");
  return withOwner(pool, principal, (client) => insertGrant(client, principal.userId, "external"));
}

// Eval issuance shares the transaction timestamp with its newly created owner.
export async function insertGrant(client: PoolClient, userId: string, kind: "external" | "eval") {
  const token = tokenPrefixes[kind] + randomBytes(32).toString("base64url");
  const { rows } = await client.query<GrantRow>(
    `INSERT INTO twiggy.tokens(user_id,digest,kind,issued_at,expires_at)
     SELECT $1,$2,$3,issued,issued + CASE WHEN $3='eval' THEN interval '24 hours'
       ELSE interval '168 hours' END
     FROM (SELECT CASE WHEN $3='eval' THEN transaction_timestamp()
       ELSE clock_timestamp() END AS issued) t
     RETURNING id,expires_at`,
    [userId, digestToken(token), kind],
  );
  const row = rows[0];
  if (!row) throw new Error("Grant insert failed");
  return IssuedGrant.parse({ ...projectGrant(row), token });
}

export function revokeGrant(pool: Pool, principal: Principal, id: string) {
  requireScope(principal, "grants:manage");
  return withOwner(pool, principal, async (client) => {
    const result = await client.query(
      "UPDATE twiggy.tokens SET revoked_at=coalesce(revoked_at,clock_timestamp()) WHERE user_id=$1 AND id=$2 AND kind='external'",
      [principal.userId, id],
    );
    if (!result.rowCount) throw notFound();
  });
}
