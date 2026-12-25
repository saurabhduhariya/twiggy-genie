-- Operational counters supplement the shared spend ledger from 005.
CREATE TABLE twiggy.genie_provider_daily_usage (
  day date NOT NULL,
  provider text NOT NULL CHECK (provider IN ('gemini', 'groq')),
  tokens bigint NOT NULL CHECK (tokens >= 0),
  requests bigint NOT NULL CHECK (requests >= 0),
  PRIMARY KEY (day, provider)
);

REVOKE ALL ON twiggy.genie_provider_daily_usage FROM PUBLIC;
GRANT SELECT ON twiggy.genie_provider_daily_usage TO twiggy_runtime;
GRANT INSERT (day, provider, tokens, requests), UPDATE (tokens, requests)
  ON twiggy.genie_provider_daily_usage TO twiggy_runtime;
