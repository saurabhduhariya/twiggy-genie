import { randomBytes } from "node:crypto";
import { digestToken, tokenPrefixes, withOwner } from "../auth/principal.ts";
import type { Principal } from "../auth/principal.ts";
import type { Pool } from "../db/pool.ts";
import { HttpError, unavailable } from "../http/errors.ts";

export type DelegatedCredential = Readonly<{ id: string; bearer: string; expiresAt: number }>;

export function createCredentialVault(pool: Pool) {
  const credentials = new Map<string, DelegatedCredential>();
  const capacity = 1024;
  const key = (owner: string, conversation: string) => `${owner}:${conversation}`;

  return {
    has(owner: string, conversation: string, id: string) {
      const entry = credentials.get(key(owner, conversation));
      return entry?.id === id && entry.expiresAt > Date.now();
    },
    async bind(actor: Principal, conversation: string, turn: string) {
      if (actor.channel !== "web" && actor.channel !== "eval") throw unavailable();
      const cacheKey = key(actor.userId, conversation);
      const credential = await withOwner(pool, actor, async (client) => {
        const { rows } = await client.query<{ id: string }>(
          `SELECT r.id FROM twiggy.turns r
           JOIN twiggy.conversations c ON (c.user_id,c.id)=(r.user_id,r.conversation_id)
           WHERE r.user_id=$1 AND r.conversation_id=$2 AND r.id=$3 AND r.status='pending'
             AND r.lease_until>clock_timestamp() AND c.version=r.base_version`,
          [actor.userId, conversation, turn],
        );
        if (!rows.length) throw new HttpError(409, "TURN_STALE", "Turn is no longer active");
        const cached = credentials.get(cacheKey);
        const active =
          cached &&
          (await client.query(
            `SELECT id FROM twiggy.tokens WHERE user_id=$1 AND conversation_id=$2 AND id=$3
           AND kind='delegated' AND revoked_at IS NULL AND expires_at>clock_timestamp()`,
            [actor.userId, conversation, cached.id],
          ));
        let current = active?.rowCount ? cached : undefined;
        if (!current) {
          await client.query(
            `UPDATE twiggy.tokens SET revoked_at=clock_timestamp()
             WHERE user_id=$1 AND conversation_id=$2 AND kind='delegated' AND revoked_at IS NULL`,
            [actor.userId, conversation],
          );
          const bearer = tokenPrefixes.delegated + randomBytes(32).toString("base64url");
          const { rows } = await client.query<{ id: string; expires_at: Date }>(
            `INSERT INTO twiggy.tokens(user_id,conversation_id,digest,kind,issued_at,expires_at)
             SELECT $1,$2,$3,'delegated',stamp,stamp+interval '10 minutes'
             FROM (SELECT clock_timestamp() AS stamp) time RETURNING id,expires_at`,
            [actor.userId, conversation, digestToken(bearer)],
          );
          const issued = rows[0];
          if (!issued) throw unavailable();
          current = { id: issued.id, bearer, expiresAt: issued.expires_at.getTime() };
        }
        const bound = await client.query(
          `UPDATE twiggy.turns SET credential_id=$4 WHERE user_id=$1 AND conversation_id=$2 AND id=$3
           AND status='pending' AND lease_until>clock_timestamp()
           AND (credential_id IS NULL OR credential_id=$4)`,
          [actor.userId, conversation, turn, current.id],
        );
        if (bound.rowCount !== 1)
          throw new HttpError(409, "TURN_STALE", "Turn is no longer active");
        return current;
      });
      credentials.delete(cacheKey);
      for (const [entry, value] of credentials) {
        if (value.expiresAt <= Date.now()) credentials.delete(entry);
      }
      if (credentials.size >= capacity) {
        const oldest = credentials.keys().next().value;
        if (oldest) credentials.delete(oldest);
      }
      credentials.set(cacheKey, credential);
      return credential;
    },
    async revoke(actor: Principal, conversation: string) {
      await withOwner(pool, actor, async (client) => {
        await client.query(
          `UPDATE twiggy.tokens SET revoked_at=clock_timestamp()
           WHERE user_id=$1 AND conversation_id=$2 AND kind='delegated' AND revoked_at IS NULL`,
          [actor.userId, conversation],
        );
      });
      credentials.delete(key(actor.userId, conversation));
    },
    clear() {
      credentials.clear();
    },
  };
}

export type CredentialVault = ReturnType<typeof createCredentialVault>;
