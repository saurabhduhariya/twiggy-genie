import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "../db/pool.ts";
import { Address, Profile } from "../http/contracts.ts";
import type { AddressInput, AddressUpdate } from "../http/contracts.ts";
import { conflict, HttpError, notFound } from "../http/errors.ts";
import { requireScope, withOwner } from "../auth/principal.ts";
import type { Principal } from "../auth/principal.ts";
import { normalizeAddress } from "./geo.ts";
import { bumpCart, lockCart } from "../commerce/cart-state.ts";
import { readReceipt, storeReceipt } from "../db/receipts.ts";

type AddressRow = {
  id: string;
  label: string;
  city: string;
  lat: string;
  lng: string;
  simulated: boolean;
  version: string;
};
type ProfileRow = {
  diet: string;
  allergens: string[];
  budget_paise: number | null;
  address_id: string | null;
  version: string;
};

const addressColumns = "id,label,city,lat,lng,simulated,version";
const profileColumns = "diet,allergens,budget_paise,address_id,version";
function projectAddress(row: AddressRow): Address {
  return Address.parse({
    ...row,
    lat: Number(row.lat),
    lng: Number(row.lng),
    version: Number(row.version),
  });
}
function projectProfile(row: ProfileRow): Profile {
  return Profile.parse({
    diet: row.diet,
    allergens: row.allergens,
    budget: row.budget_paise === null ? null : row.budget_paise / 100,
    addressId: row.address_id,
    version: Number(row.version),
  });
}
export async function activeAddress(client: PoolClient, userId: string, id: string) {
  const { rows } = await client.query<AddressRow>(
    `SELECT ${addressColumns} FROM twiggy.addresses WHERE user_id=$1 AND id=$2 AND archived_at IS NULL`,
    [userId, id],
  );
  const row = rows[0];
  if (!row) throw notFound();
  return projectAddress(row);
}
async function selectedAddress(client: PoolClient, userId: string, id: string) {
  const result = await client.query(
    "SELECT 1 FROM twiggy.profiles WHERE user_id=$1 AND address_id=$2",
    [userId, id],
  );
  return Boolean(result.rowCount);
}

export function getProfile(pool: Pool, principal: Principal) {
  requireScope(principal, "profile:read");
  return withOwner(pool, principal, async (client) => {
    const { rows } = await client.query<ProfileRow>(
      `SELECT ${profileColumns} FROM twiggy.profiles WHERE user_id=$1`,
      [principal.userId],
    );
    const row = rows[0];
    if (!row) throw new HttpError(404, "PROFILE_REQUIRED", "Profile setup required");
    return projectProfile(row);
  });
}

export function saveProfile(pool: Pool, principal: Principal, input: Profile) {
  requireScope(principal, "profile:write");
  return withOwner(pool, principal, async (client) => {
    const cart = await lockCart(client, principal.userId);
    const current = await client.query<{ version: string }>(
      "SELECT version FROM twiggy.profiles WHERE user_id=$1",
      [principal.userId],
    );
    const row = current.rows[0];
    if (input.version !== (row ? Number(row.version) : 0)) throw conflict();
    if (input.addressId !== null) await activeAddress(client, principal.userId, input.addressId);
    const budget = input.budget === null ? null : Math.round(input.budget * 100);
    const values = [principal.userId, input.diet, input.allergens, budget, input.addressId];
    const changed = row
      ? await client.query<ProfileRow>(
          `UPDATE twiggy.profiles SET diet=$2,allergens=$3,budget_paise=$4,address_id=$5,version=version+1
         WHERE user_id=$1 AND version=$6 RETURNING ${profileColumns}`,
          [...values, input.version],
        )
      : await client.query<ProfileRow>(
          `INSERT INTO twiggy.profiles(user_id,diet,allergens,budget_paise,address_id,version)
         VALUES ($1,$2,$3,$4,$5,1) RETURNING ${profileColumns}`,
          values,
        );
    const updated = changed.rows[0];
    if (!updated) throw conflict();
    await bumpCart(client, principal.userId, cart.id, cart.version);
    return projectProfile(updated);
  });
}

export function listAddresses(pool: Pool, principal: Principal) {
  requireScope(principal, "profile:read");
  return withOwner(pool, principal, async (client) => {
    const { rows } = await client.query<AddressRow>(
      `SELECT ${addressColumns} FROM twiggy.addresses WHERE user_id=$1 AND archived_at IS NULL ORDER BY id`,
      [principal.userId],
    );
    return { addresses: rows.map(projectAddress) };
  });
}

export function addAddress(pool: Pool, principal: Principal, input: AddressInput, key: string) {
  requireScope(principal, "profile:write");
  const normalized = normalizeAddress(input);
  const hash = createHash("sha256").update(JSON.stringify(normalized)).digest();
  return withOwner(pool, principal, async (client) => {
    const existing = await readReceipt(client, principal.userId, "address.create", key, hash);
    if (existing) return Address.parse({ ...normalized, ...existing, simulated: false });
    const { rows } = await client.query<AddressRow>(
      `INSERT INTO twiggy.addresses(user_id,label,city,lat,lng,simulated,version)
       VALUES ($1,$2,$3,$4,$5,false,1) RETURNING ${addressColumns}`,
      [principal.userId, normalized.label, normalized.city, normalized.lat, normalized.lng],
    );
    const row = rows[0];
    if (!row) throw new Error("Address insert failed");
    const address = projectAddress(row);
    await storeReceipt(client, principal.userId, "address.create", key, hash, {
      id: address.id,
      version: address.version,
    });
    return address;
  });
}

export function replaceAddress(pool: Pool, principal: Principal, id: string, input: AddressUpdate) {
  requireScope(principal, "profile:write");
  const normalized = normalizeAddress(input);
  return withOwner(pool, principal, async (client) => {
    const previous = await activeAddress(client, principal.userId, id);
    if (previous.version !== input.version) throw conflict();
    const cart = (await selectedAddress(client, principal.userId, id))
      ? await lockCart(client, principal.userId)
      : null;
    const { rows } = await client.query<AddressRow>(
      `UPDATE twiggy.addresses SET label=$3,city=$4,lat=$5,lng=$6,version=version+1
       WHERE user_id=$1 AND id=$2 AND archived_at IS NULL AND version=$7 RETURNING ${addressColumns}`,
      [
        principal.userId,
        id,
        normalized.label,
        normalized.city,
        normalized.lat,
        normalized.lng,
        input.version,
      ],
    );
    const row = rows[0];
    if (!row) throw conflict();
    if (cart) await bumpCart(client, principal.userId, cart.id, cart.version);
    return projectAddress(row);
  });
}

export function archiveAddress(pool: Pool, principal: Principal, id: string, version: number) {
  requireScope(principal, "profile:write");
  return withOwner(pool, principal, async (client) => {
    const previous = await activeAddress(client, principal.userId, id);
    if (previous.version !== version) throw conflict();
    if (await selectedAddress(client, principal.userId, id))
      throw new HttpError(409, "ADDRESS_ACTIVE", "Select another address before archiving");
    const result = await client.query(
      "UPDATE twiggy.addresses SET archived_at=clock_timestamp(),version=version+1 WHERE user_id=$1 AND id=$2 AND archived_at IS NULL AND version=$3",
      [principal.userId, id, version],
    );
    if (!result.rowCount) throw conflict();
  });
}
