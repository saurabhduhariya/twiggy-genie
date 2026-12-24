import { z } from "zod";
import type { PoolClient } from "./pool.ts";
import { Id, Version } from "../http/contracts.ts";
import { HttpError } from "../http/errors.ts";

const receiptResult = z.strictObject({ id: Id, version: Version });
export type ReceiptResult = z.infer<typeof receiptResult>;

// Call under the owner lock. An expired receipt has no replay authority.
export async function readReceipt(
  client: PoolClient,
  userId: string,
  operation: string,
  key: string,
  hash: Buffer,
) {
  const { rows } = await client.query<{ request_hash: Buffer; result: unknown }>(
    `SELECT request_hash,result FROM twiggy.receipts
     WHERE user_id=$1 AND operation=$2 AND key=$3 AND expires_at>clock_timestamp()`,
    [userId, operation, key],
  );
  const row = rows[0];
  if (!row) return null;
  if (!row.request_hash.equals(hash))
    throw new HttpError(409, "KEY_REUSED", "Idempotency key already used for different input");
  return receiptResult.parse(row.result);
}

export async function storeReceipt(
  client: PoolClient,
  userId: string,
  operation: string,
  key: string,
  hash: Buffer,
  result: ReceiptResult,
) {
  const stored = await client.query(
    `INSERT INTO twiggy.receipts(user_id,operation,key,request_hash,result,expires_at)
     VALUES ($1,$2,$3,$4,$5,clock_timestamp()+interval '24 hours')
     ON CONFLICT (user_id,operation,key) DO UPDATE
     SET request_hash=excluded.request_hash,result=excluded.result,expires_at=excluded.expires_at`,
    [userId, operation, key, hash, JSON.stringify(receiptResult.parse(result))],
  );
  if (stored.rowCount !== 1) throw new Error("Receipt write failed");
}
