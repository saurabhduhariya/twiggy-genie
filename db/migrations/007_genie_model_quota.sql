CREATE TABLE twiggy.genie_model_daily_usage (
  day date NOT NULL,
  model text NOT NULL CHECK (model IN (
    'gemini-4-hydrogen', 'gemini-helium', 'gemini-3.5-flash-lite', 'openai/gpt-oss-120b'
  )),
  tokens bigint NOT NULL CHECK (tokens >= 0),
  requests bigint NOT NULL CHECK (requests >= 0),
  PRIMARY KEY (day, model)
);

CREATE TABLE twiggy.genie_model_backoff (
  model text PRIMARY KEY CHECK (model IN (
    'gemini-4-hydrogen', 'gemini-helium', 'gemini-3.5-flash-lite', 'openai/gpt-oss-120b'
  )),
  unavailable_until timestamptz NOT NULL
);

REVOKE ALL ON twiggy.genie_model_daily_usage, twiggy.genie_model_backoff FROM PUBLIC;
GRANT SELECT ON twiggy.genie_model_daily_usage, twiggy.genie_model_backoff TO twiggy_runtime;
GRANT INSERT (day, model, tokens, requests), UPDATE (tokens, requests)
  ON twiggy.genie_model_daily_usage TO twiggy_runtime;
GRANT INSERT (model, unavailable_until), UPDATE (unavailable_until)
  ON twiggy.genie_model_backoff TO twiggy_runtime;
