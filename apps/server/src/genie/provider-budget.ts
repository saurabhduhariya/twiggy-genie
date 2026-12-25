import type { Pool } from "../db/pool.ts";
import { transaction } from "../db/pool.ts";

export class ProviderBudgetExceeded extends Error {
  readonly scope: "shared" | "provider";

  constructor(scope: "shared" | "provider") {
    super("Daily assistant limit reached");
    this.scope = scope;
  }
}

export async function reserveProviderBudget(
  pool: Pool,
  provider: "gemini" | "groq",
  tokens: number,
  spend: number,
  caps: {
    tokenCap: number;
    spendCap: number;
    providerTokenCap: number;
    providerRequestCap: number;
  },
) {
  await transaction(pool, async (client) => {
    // Lock the same shared row first for either provider. A provider cap denial
    // rolls the shared reservation back before another attempt may reserve.
    const shared = await client.query<{ day: string }>(
      `INSERT INTO twiggy.genie_daily_usage(tokens,spend_microusd)
       SELECT $1::bigint,$2::bigint WHERE $1<=$3::bigint AND $2<=$4::bigint
       ON CONFLICT (day) DO UPDATE SET tokens=twiggy.genie_daily_usage.tokens+excluded.tokens,
         spend_microusd=twiggy.genie_daily_usage.spend_microusd+excluded.spend_microusd
       WHERE twiggy.genie_daily_usage.tokens+excluded.tokens<=$3
         AND twiggy.genie_daily_usage.spend_microusd+excluded.spend_microusd<=$4
       RETURNING day::text`,
      [tokens, spend, caps.tokenCap, caps.spendCap],
    );
    const day = shared.rows[0]?.day;
    if (!day) throw new ProviderBudgetExceeded("shared");
    const quota = await client.query(
      `INSERT INTO twiggy.genie_provider_daily_usage(day,provider,tokens,requests)
       SELECT $1::date,$2,$3::bigint,1 WHERE $3<=$4::bigint AND 1<=$5::bigint
       ON CONFLICT (day,provider) DO UPDATE
         SET tokens=twiggy.genie_provider_daily_usage.tokens+excluded.tokens,
             requests=twiggy.genie_provider_daily_usage.requests+1
       WHERE twiggy.genie_provider_daily_usage.tokens+excluded.tokens<=$4::bigint
         AND twiggy.genie_provider_daily_usage.requests+1<=$5::bigint`,
      [day, provider, tokens, caps.providerTokenCap, caps.providerRequestCap],
    );
    if (quota.rowCount !== 1) throw new ProviderBudgetExceeded("provider");
  });
}
