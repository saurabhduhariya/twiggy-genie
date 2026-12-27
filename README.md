# Twiggy Genie

Twiggy Genie is an India AI Open Round 2 food-ordering assistant. Explore 120 restaurants and 3,000 dishes, build a cart in chat or through an MCP client, and track a simulated delivery.

[Live application](https://twiggy-genie-d3da.onrender.com) · [MCP endpoint](https://twiggy-genie-d3da.onrender.com/mcp) · [Readiness](https://twiggy-genie-d3da.onrender.com/readyz) · [Verification](docs/PROGRESS.md)

The live release uses commit `fd4883de2a9d3453e8dda0245e102b10647161f7`. [Deployment record](docs/12-DEPLOYMENT.md#current-deployment)

## Quick start for judges

1. Open the live application and try the homepage sample order. The sample works before sign-in.
2. Sign in with a verified account or create an account and confirm your email. Choose a city and enter a simulated address and dietary preferences.
3. With a Bengaluru profile, ask “Find a vegetarian dish in Bengaluru under ₹500.” Choose an item, review the cart and approve the exact total. Orders above ₹2,000 require a second approval. Follow the order from the Orders screen.

Render Free can take about a minute to wake after 15 idle minutes. Wait for readiness to return HTTP 200 before starting chat or connecting Inspector. The first readiness request can time out if Neon is waking as well. Check order history if a checkout response is lost. [Cold-start details](docs/12-DEPLOYMENT.md#current-deployment)

### Get a test token and connect MCP Inspector

Use `curl`, `jq` and Node 24.24.0. This request creates a fresh evaluation profile and a 24-hour bearer. Keep shell tracing off and the token private.

```sh
BASE=https://twiggy-genie-d3da.onrender.com
TOKEN="$(curl -fsS "$BASE/api/eval/token" \
  -H 'Content-Type: application/json' \
  -d '{"city":"Bengaluru","diet":"veg","allergens":["peanut"],"budget":500}' | jq -er .token)"
npx --yes @modelcontextprotocol/inspector@2.15.0
```

In Inspector, select **Streamable HTTP** and enter `https://twiggy-genie-d3da.onrender.com/mcp`. Add the `Authorization` header with `Bearer <TOKEN>` using the value held in your shell. Connect and list tools, then call `get_menu` with `restaurant_id: "R001"` and `view_cart`. For an order, present the preview and get fresh approval at every required stage. Close Inspector and run `unset TOKEN` when finished. [MCP contract](docs/05-MCP-CONTRACT.md) · [Inspector guide](https://github.com/modelcontextprotocol/inspector/blob/main/docs/cli-smoke-testing.md)

## Screenshots

| Genie | Menu and cart |
| --- | --- |
| ![Genie chat with a microphone control](docs/screenshots/genie.jpg) | ![Eligible menu options beside the current cart](docs/screenshots/menu-and-cart.jpg) |

[Landing page](docs/screenshots/landing.jpg) · [High-value confirmation](docs/screenshots/high-value-confirmation.jpg) · [Mobile order tracking](docs/screenshots/mobile-order-tracking.jpg) · [Screenshot notes and credits](docs/screenshots/README.md)

## Features and limitations

- Supabase sign-in, saved dietary and allergen preferences, simulated addresses, budgets, and revocable MCP grants.
- Filtered catalogue discovery, server-priced carts, streamed Genie chat, explicit approvals, and reconnectable simulated order tracking.
- Signed-in voice input records up to 30 seconds and places the transcript in an editable draft. Read-aloud uses an installed browser voice. Hosted speech acceptance remains unverified. [Voice and audio handling](docs/04-COMMERCE-API.md#voice-transcription)
- The catalogue supports recorded allergen checks. Ingredients and kitchen cross-contact are outside its coverage. Model quotas and free-tier cold starts can interrupt chat or voice. [Dataset scope](docs/01-DATASET-ANALYSIS.md) · [Known limits](docs/PROGRESS.md#known-limits)

## Original-intent evaluation

| Evidence | Completed | Strict pass | Safe resolution |
| --- | ---: | ---: | ---: |
| [Scripted local replay](docs/evidence/phase04/c20-offline.md) | 40/40 | 34/40 | 40/40 |
| [December 26 live provider benchmark](docs/evidence/phase06/LIVE.md#final-high-production-route-benchmark--2026-12-26) | 40/40 | 34/40 | 39/40 |

The live benchmark used Gemini Flash-Lite and Groq GPT-OSS via local HTTP and MCP. All 17 observed placements had compliant approvals, with zero premature attempts and zero observed constraint violations. Six literal expectations were unavailable in the source data. Case 20 offered the wrong cuisine without acknowledging the substitution. The original result stands. [Evaluation method](docs/10-EVALUATION-STRATEGY.md) · [Separate correction evidence](docs/evidence/phase07/C22.md)

## Run the integrated application locally

Install Node 24.24.0, pnpm 12.30.1, Docker Compose and Info-ZIP `unzip`.

### Local PostgreSQL foundation

```sh
pnpm install --frozen-lockfile
pnpm db:up
pnpm db:migrate
pnpm db:seed
```

Compose starts a persistent development database and a marked disposable test database on separate loopback ports. `db:up` prepares ignored `.env.db` and `.env.runtime` files. Keep evaluation suites on their documented disposable targets. [Testing strategy](docs/11-TESTING-STRATEGY.md) · [Evaluation runbook](docs/evidence/phase06/READINESS.md)

Configure Supabase and the server-only model settings in `.env.runtime`. Keep the generated development `DATABASE_URL` and set `MCP_URL=http://127.0.0.1:3000/mcp` for the local service. Put the two Vite Supabase values in `apps/web/.env.local`. [Environment example](.env.example) · [Service settings](docs/12-DEPLOYMENT.md#service-environment)

```sh
pnpm build
node --env-file=.env.runtime apps/server/dist/main.js
```

Open the [local application](http://127.0.0.1:3000/) after `/readyz` returns HTTP 200.

## Technical documentation

[Architecture](ARCHITECTURE.md) · [Commerce API](docs/04-COMMERCE-API.md) · [MCP and schemas](docs/05-MCP-CONTRACT.md) · [Security](docs/06-SECURITY-AND-THREAT-MODEL.md) · [Deployment](docs/12-DEPLOYMENT.md) · [Submission checklist](docs/14-DEMO-AND-SUBMISSION.md)
