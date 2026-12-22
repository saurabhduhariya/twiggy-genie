import { z } from "zod";
import { transaction } from "../db/pool.ts";
import type { Pool } from "../db/pool.ts";
import { Allergens, City, Diet, Rupees } from "../http/contracts.ts";
import { cityCentres } from "../profiles/geo.ts";
import { insertGrant } from "./grants.ts";

export const EvalProfile = z.strictObject({
  diet: Diet,
  allergens: Allergens,
  city: City,
  budget: Rupees.optional(),
});

export function mintEvaluationToken(pool: Pool, profile: z.infer<typeof EvalProfile>) {
  return transaction(pool, async (client) => {
    const { rows: users } = await client.query<{ id: string }>(
      `INSERT INTO twiggy.users(kind,expires_at)
       VALUES ('eval',transaction_timestamp()+interval '24 hours') RETURNING id`,
    );
    const user = users[0];
    if (!user) throw new Error("Evaluation owner insert failed");
    const [lat, lng] = cityCentres[profile.city];
    const { rows: addresses } = await client.query<{ id: string }>(
      `INSERT INTO twiggy.addresses(user_id,label,city,lat,lng,simulated)
       VALUES ($1,'City centre',$2,$3,$4,true) RETURNING id`,
      [user.id, profile.city, lat, lng],
    );
    const address = addresses[0];
    if (!address) throw new Error("Evaluation address insert failed");
    await client.query(
      `INSERT INTO twiggy.profiles(user_id,diet,allergens,budget_paise,address_id)
       VALUES ($1,$2,$3,$4,$5)`,
      [
        user.id,
        profile.diet,
        profile.allergens,
        profile.budget === undefined ? null : Math.round(profile.budget * 100),
        address.id,
      ],
    );
    await client.query("INSERT INTO twiggy.carts(user_id) VALUES ($1)", [user.id]);
    const { token } = await insertGrant(client, user.id, "eval");
    return { token };
  });
}
