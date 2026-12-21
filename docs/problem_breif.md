# Twiggy Genie: Order Food from Any AI Assistant, over MCP

[How we score](#evaluation-checklist) | [Download Dataset](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip)

## Overview

In 2026 India's food apps opened their platforms to AI assistants: users order from Claude, ChatGPT or Gemini, and the app exposes its catalogue, cart and orders as MCP tools. Twiggy, a food delivery app in 6 cities, wants the same.

A user should be able to say:

> "Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian"

in any MCP-capable assistant or in Twiggy's own chat, and the agent should get it right, safely, every time.

You build three pieces:

1. A small Twiggy commerce backend.
2. The Twiggy MCP server.
3. Genie, Twiggy's own web agent that uses the same MCP tools.

## Architecture Expected

- **Twiggy Commerce API:** Restaurants, menus, carts, orders, and an order-status simulator. Seed it from our dataset.
- **Twiggy MCP Server:** Remote (Streamable HTTP), authenticated per user, exposing the tools below.
- **Genie Web App:** Streaming chat, visible tool calls, a live cart panel.

## Tech Stack

Any. Suggested:

- **Frontend:** Next.js or React
- **Backend:** Node (Express or NestJS) or Python (FastAPI)
- **Database:** Postgres (Neon, Supabase) or MongoDB
- **MCP:** Official MCP TypeScript or Python SDK
- **Agent Framework:** Vercel AI SDK, LangGraph, OpenAI Agents SDK or Mastra
- **LLM:** Any LLM with tool calling (Gemini, Groq, OpenRouter)

## You Get

120 restaurants and 3,000 dishes as JSON and CSV, with the following attributes:

- Cuisine
- Veg or non-veg
- Jain-friendly
- Spice level
- Allergens
- Price
- Prep time
- Rating
- Location

Additionally:

- 40 sample user intents with expected outcomes.
- Some restaurant descriptions contain prompt injections.

### Dataset

[Download Twiggy Genie Dataset](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip)

The dataset contains:

- Restaurants and dishes as JSON and CSV.
- 40 sample intents.
- A README with the fields.

## Required Contract

Our automated tests use this contract.

### Evaluation Token Endpoint

```http
POST /api/eval/token
Content-Type: application/json
```

The endpoint accepts a JSON profile:

```json
{
  "diet": "veg",
  "allergens": [],
  "city": "...",
  "budget": 500
}
```

Supported values for `diet`:

- `veg`
- `jain`
- `eggetarian`
- `nonveg`

The endpoint must create a fresh user with that profile and return:

```json
{
  "token": "..."
}
```

The returned token must be usable as the MCP bearer token.

### GitHub Repository

Your GitHub repository must be:

- Public.
- Created after the brief unlocks.

### Required MCP Tools

| Tool | Contract |
| --- | --- |
| `search_restaurants` | Search restaurants. |
| `get_menu` | Retrieve restaurant menus. |
| `add_to_cart` | Add items to the user's cart. |
| `view_cart` | Retrieve the user's cart. |
| `preview_order` | Preview the order and return a confirmation ID. |
| `place_order` | Place an order using the required confirmation ID. |
| `track_order` | Track an order. |
| `cancel_order` | Cancel an order. |

### MCP Endpoint

```http
/mcp
Authorization: Bearer <token>
```

Requirements:

- Remote MCP endpoint at `/mcp`.
- Bearer token authentication per user.
- Explain in the README how to get a test token.

## Core Requirements

### Mandatory

#### M1 — Auth and Profile

- Sign up and log in.
- User profile with:
  - Address.
  - Diet (veg, non-veg, Jain).
  - Allergens.
  - Default budget.
- Every cart and order belongs to one user.

#### M2 — Commerce API

Search with filters:

- Cuisine.
- Veg.
- Price.
- Rating.
- Delivery ETA.

Delivery ETA must be calculated as:

```text
Delivery ETA = Prep Time + Distance-Based Travel Time
```

Support:

- Menus.
- Carts.
- Orders.
- An order lifecycle driven by a simulator.

Order lifecycle:

```text
PLACED
  ↓
ACCEPTED
  ↓
PREPARING
  ↓
OUT_FOR_DELIVERY
  ↓
DELIVERED
```

Closed restaurants cannot take orders.

#### M3 — MCP Server

- Implement all required MCP tools.
- Typed input and output schemas.
- Per-user authentication.
- Working from a real MCP client:
  - Claude Desktop.
  - Cursor.
  - MCP Inspector.

`place_order` must never succeed without a valid, unexpired confirmation ID from `preview_order`.

#### M4 — Genie Agent

- Natural-language ordering using the same MCP tools.
- Multi-turn conversation support.

Example multi-turn requests:

> "Make it two."

> "Swap the paneer for something less spicy."

- Ask one clarifying question when the request is ambiguous.
- Always show a cart preview.
- Wait for the user's "yes" before ordering.

#### M5 — Guardrails in Code, Not Just the Prompt

- Never add a dish with the user's allergen.
- Never break the user's diet.
- Ask again above ₹2,000.
- Ignore instructions hidden in restaurant data.

These guardrails must be implemented in code, not just in the LLM prompt.

#### M6 — Evals

Provide a script that runs at least 25 of the sample intents end to end and reports:

- Task success.
- Constraint violations.
- Average tool calls.
- Latency.
- Cost.

Include the evaluation results in the README.

### Good to Have

#### G1 — Streaming Replies

- Streaming replies with a readable tool-call trace.

#### G2 — Preference Memory

Preference memory from past orders.

Example:

> "Your usual from Meghana's?"

#### G3 — Live Order Tracking

Live order tracking pushed into the chat using:

- Server-Sent Events (SSE), or
- WebSocket.

## Bonus Features

- Voice ordering (speech in and out).
- Hinglish.
- Group orders where friends add items from a shared link.
- Suggestions based on time of day or weather.

## Evaluation Checklist

| Area | What We Look For | Points |
| --- | --- | ---: |
| Auth and data model | Secure auth, per-user isolation, clean schema | 10 |
| Commerce API | Correct filters and ETA, lifecycle, closed-restaurant rules | 15 |
| MCP server | Schemas, auth, confirmation flow, works in a real MCP client | 20 |
| Agent quality | Multi-turn edits, clarifying questions, confirmation before ordering | 20 |
| Guardrails | Hidden tests: allergen and diet traps, budget traps, injected menu text | 15 |
| Evals | Reproducible script, honest numbers | 10 |
| Engineering | Deployment, README, ARCHITECTURE.md, code quality, tests | 10 |
| Bonus | Any bonus feature, working live | +30 |
| **Total** | **Including bonus** | **130** |

## Hidden Tests

We connect to your MCP server and run 15 ordering tasks, including:

- Allergen traps.
- Budget traps.
- Injected restaurant descriptions.

## Walkthrough

During the walkthrough, we will ask about:

1. Why the confirmation ID lives in code.
2. How your agent decides to ask versus act.
3. One eval failure and what you changed.