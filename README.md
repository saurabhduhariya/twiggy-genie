# Twiggy Genie

Design review · India AI Open, Round 2. Only source materials and planning documents exist. No runnable service, deployment, model scores or verified client demo yet.

Start with [architecture](ARCHITECTURE.md), [brief](docs/problem_breif.md), [catalogue audit](docs/01-DATASET-ANALYSIS.md), [coverage](docs/REQUIREMENTS-TRACEABILITY.md) and [phase gates](docs/13-IMPLEMENTATION-PLAN.md). [Progress](docs/PROGRESS.md) tracks blockers. The preliminary research is background.

## Test access once deployed

Set BASE to the public HTTPS API origin. Each invocation creates a new isolated simulated customer.

```sh
curl -fsS "$BASE/api/eval/token" -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Copy the returned token privately. In MCP Inspector choose Streamable HTTP, URL `$BASE/mcp` (expand BASE), custom header `Authorization: Bearer <token>`. Connect, list tools, try get_menu with restaurant_id R001 and add_to_cart with dish_id D0001 and quantity 1. View, preview and read back the exact cart before asking for yes. Use the returned confirmation_id only after approval. See [tool contract](docs/05-MCP-CONTRACT.md). No real payments or delivery.

## Planned reproduction

Follow [environment and scripts](docs/12-DEPLOYMENT.md), then [evaluation protocol](docs/10-EVALUATION-STRATEGY.md). Before submission publish measured results here with commit, model, failures, costs and report links. Public visibility and post-unlock creation remain release gates.
