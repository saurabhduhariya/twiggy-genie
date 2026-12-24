import type { PoolClient } from "../db/pool.ts";
import { Limits, Profile } from "../http/contracts.ts";
import type { Location } from "./eligibility.ts";

type OwnerRow = {
  cart_id: string;
  cart_version: string;
  restaurant_id: string | null;
  constraints: unknown;
  diet: string | null;
  allergens: string[] | null;
  budget_paise: number | null;
  address_id: string | null;
  profile_version: string | null;
  city: Location["city"] | null;
  lat: number | null;
  lng: number | null;
};

// Use only after the authenticated owner's row has been locked by withOwner.
export async function ownerState(client: PoolClient, userId: string) {
  const { rows } = await client.query<OwnerRow>(
    `SELECT c.id AS cart_id,c.version AS cart_version,c.restaurant_id,c.constraints,
       p.diet,p.allergens,p.budget_paise,p.address_id,p.version AS profile_version,
       a.city,a.lat::float8,a.lng::float8
     FROM twiggy.carts c LEFT JOIN twiggy.profiles p ON p.user_id=c.user_id
     LEFT JOIN twiggy.addresses a ON a.user_id=p.user_id AND a.id=p.address_id
       AND a.archived_at IS NULL WHERE c.user_id=$1`,
    [userId],
  );
  const row = rows[0];
  if (!row) throw new Error("Owner cart missing");
  return {
    row,
    limits: Limits.parse(row.constraints),
    profile:
      row.diet === null
        ? null
        : Profile.parse({
            diet: row.diet,
            allergens: row.allergens,
            budget: row.budget_paise === null ? null : row.budget_paise / 100,
            addressId: row.address_id,
            version: Number(row.profile_version),
          }),
    address:
      row.city === null || row.lat === null || row.lng === null
        ? null
        : { city: row.city, lat: row.lat, lng: row.lng },
  };
}
