import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "../db/pool.ts";
import { transaction } from "../db/pool.ts";
import { forbidden, unauthorized, unavailable } from "../http/errors.ts";
import type { VerifyAccessToken } from "./supabase.ts";

export const tokenPrefixes = {
  external: "twig_ext_",
  eval: "twig_eval_",
  delegated: "twig_del_",
} as const;
type OpaqueKind = "external" | "eval";
type Channel = "web" | "delegated" | OpaqueKind;
export type Scope = "profile:read" | "profile:write" | "grants:manage" | "commerce" | "chat";
const scopes: Record<Channel, readonly Scope[]> = {
  web: Object.freeze(["profile:read", "profile:write", "grants:manage", "commerce", "chat"]),
  eval: Object.freeze(["profile:read", "commerce"]),
  external: Object.freeze(["commerce"]),
  delegated: Object.freeze(["commerce"]),
};
export type Principal = Readonly<{
  userId: string;
  channel: Channel;
  credentialId: string | null;
  scopes: readonly Scope[];
  expiresAt: number;
  delegation?: Readonly<{ conversationId: string; turnId: string }> | undefined;
}>;
export const digestToken = (token: string) => createHash("sha256").update(token).digest();

export function requireScope(principal: Principal, scope: Scope) {
  if (!principal.scopes.includes(scope)) throw forbidden();
}

function makePrincipal(
  userId: string,
  channel: Channel,
  credentialId: string | null,
  expiresAt: Date,
): Principal {
  return Object.freeze({
    userId,
    channel,
    credentialId,
    scopes: scopes[channel],
    expiresAt: expiresAt.getTime(),
  });
}

export async function resolvePrincipal(
  pool: Pool,
  verify: VerifyAccessToken | undefined,
  token: string,
  transport: "rest" | "mcp",
  turnId?: string,
): Promise<Principal> {
  const opaque = (["external", "eval"] as const).find((kind) =>
    token.startsWith(tokenPrefixes[kind]),
  );
  if (opaque) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token.slice(tokenPrefixes[opaque].length)))
      throw unauthorized();
    const { rows } = await pool.query<{ id: string; user_id: string; expires_at: Date }>(
      `SELECT t.id,t.user_id,least(t.expires_at,coalesce(u.expires_at,t.expires_at)) AS expires_at
       FROM twiggy.tokens t JOIN twiggy.users u ON u.id=t.user_id
       WHERE t.digest=$1 AND t.kind=$2 AND u.kind=$3 AND t.revoked_at IS NULL
       AND t.expires_at>clock_timestamp() AND u.disabled_at IS NULL
       AND (u.expires_at IS NULL OR u.expires_at>clock_timestamp())`,
      [digestToken(token), opaque, opaque === "external" ? "registered" : "eval"],
    );
    const row = rows[0];
    if (!row) throw unauthorized();
    if (opaque === "external" && transport === "rest") throw forbidden();
    return makePrincipal(row.user_id, opaque, row.id, row.expires_at);
  }
  if (token.startsWith(tokenPrefixes.delegated)) {
    if (
      transport !== "mcp" ||
      !turnId ||
      !/^[A-Za-z0-9_-]{43}$/.test(token.slice(tokenPrefixes.delegated.length))
    )
      throw unauthorized();
    const { rows } = await pool.query<{
      id: string;
      user_id: string;
      conversation_id: string;
      expires_at: Date;
    }>(
      `SELECT t.id,t.user_id,t.conversation_id,
          least(t.expires_at,u.expires_at,r.lease_until) AS expires_at
       FROM twiggy.tokens t
       JOIN twiggy.users u ON u.id=t.user_id
       JOIN twiggy.turns r ON (r.user_id,r.conversation_id,r.credential_id) =
         (t.user_id,t.conversation_id,t.id)
       JOIN twiggy.conversations c ON (c.user_id,c.id)=(r.user_id,r.conversation_id)
       WHERE t.digest=$1 AND r.id=$2 AND t.kind='delegated' AND t.revoked_at IS NULL
         AND least(t.expires_at,u.expires_at,r.lease_until)>clock_timestamp()
         AND u.disabled_at IS NULL AND r.status='pending' AND c.version=r.base_version
         AND (u.kind='registered' AND r.source_credential_id IS NULL OR u.kind='eval' AND EXISTS (
           SELECT 1 FROM twiggy.tokens source WHERE (source.user_id,source.id)=(r.user_id,r.source_credential_id)
             AND source.kind='eval' AND source.revoked_at IS NULL AND source.expires_at>clock_timestamp()
         ))`,
      [digestToken(token), turnId],
    );
    const row = rows[0];
    if (!row) throw unauthorized();
    return Object.freeze({
      ...makePrincipal(row.user_id, "delegated", row.id, row.expires_at),
      delegation: Object.freeze({ conversationId: row.conversation_id, turnId }),
    });
  }
  if (!verify) throw transport === "mcp" ? unauthorized() : unavailable();
  const identity = await verify(token);
  if (!Number.isFinite(identity.expiresAt.getTime()) || identity.expiresAt.getTime() <= Date.now())
    throw unauthorized();
  if (transport !== "rest") throw forbidden();
  return transaction(pool, async (client) => {
    await client.query(
      "INSERT INTO twiggy.users(kind,auth_sub) VALUES ('registered',$1) ON CONFLICT(auth_sub) DO NOTHING",
      [identity.subject],
    );
    const { rows } = await client.query<{ id: string; disabled_at: Date | null }>(
      "SELECT id,disabled_at FROM twiggy.users WHERE auth_sub=$1 AND kind='registered' FOR UPDATE",
      [identity.subject],
    );
    const row = rows[0];
    if (!row || row.disabled_at || identity.expiresAt.getTime() <= Date.now()) throw unauthorized();
    await client.query(
      "INSERT INTO twiggy.carts(user_id) VALUES ($1) ON CONFLICT(user_id) DO NOTHING",
      [row.id],
    );
    return makePrincipal(row.id, "web", null, identity.expiresAt);
  });
}

// All owner writes and revocations take the same lock. Re-read credentials after the wait.
export async function withOwner<T>(
  pool: Pool,
  principal: Principal,
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  return transaction(pool, async (client) => {
    const locked = await client.query("SELECT id FROM twiggy.users WHERE id=$1 FOR UPDATE", [
      principal.userId,
    ]);
    if (!locked.rowCount) throw unauthorized();
    const active = await client.query<{ active: boolean }>(
      `SELECT disabled_at IS NULL AND (expires_at IS NULL OR expires_at>clock_timestamp())
       AND $2::timestamptz>clock_timestamp() AND ($3::text IS NULL OR kind=$3) AS active
       FROM twiggy.users WHERE id=$1`,
      [
        principal.userId,
        new Date(principal.expiresAt),
        principal.channel === "delegated"
          ? null
          : principal.channel === "eval"
            ? "eval"
            : "registered",
      ],
    );
    if (!active.rows[0]?.active) throw unauthorized();
    if (principal.channel !== "web") {
      const credential = await client.query(
        `SELECT id FROM twiggy.tokens WHERE user_id=$1 AND id=$2 AND kind=$3
         AND revoked_at IS NULL AND expires_at>clock_timestamp()`,
        [principal.userId, principal.credentialId, principal.channel],
      );
      if (!credential.rowCount) throw unauthorized();
    }
    if (principal.channel === "delegated") {
      const activeTurn = await client.query(
        `SELECT r.id FROM twiggy.turns r
         JOIN twiggy.conversations c ON (c.user_id,c.id)=(r.user_id,r.conversation_id)
         WHERE r.user_id=$1 AND r.id=$2 AND r.conversation_id=$3 AND r.credential_id=$4
         AND r.status='pending' AND r.lease_until>clock_timestamp() AND r.base_version=c.version
           AND (r.source_credential_id IS NULL OR EXISTS (
             SELECT 1 FROM twiggy.tokens source WHERE (source.user_id,source.id)=(r.user_id,r.source_credential_id)
               AND source.kind='eval' AND source.revoked_at IS NULL AND source.expires_at>clock_timestamp()
           ))`,
        [
          principal.userId,
          principal.delegation?.turnId,
          principal.delegation?.conversationId,
          principal.credentialId,
        ],
      );
      if (!activeTurn.rowCount) throw unauthorized();
    }
    return operation(client);
  });
}
