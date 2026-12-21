
# Twiggy Genie — Preliminary Technical Research

**Competition:** India AI Open Challenge  
**Research date:** December 21, 2026  
**Status:** Preliminary research and architecture recommendations  
**Project:** Twiggy Genie — AI-powered food ordering over MCP

---

## 1. Purpose of This Document

This document contains preliminary technical research, architectural recommendations, dataset observations, implementation strategies, and security considerations for Twiggy Genie.

It is intended to provide context to the coding agent responsible for generating the final architecture documentation and implementation plans.

### Source-of-truth hierarchy

1. Official challenge brief.
2. Official dataset and its README.
3. Current official technical documentation.
4. Approved architectural decisions.
5. This preliminary research document.

The recommendations in this document are not final architectural decisions.

The implementing agent must independently validate dataset observations, SDK compatibility, model availability, deployment limitations, and technical assumptions before finalizing the architecture.

Do not blindly implement recommendations that conflict with the official challenge requirements.

---

## 2. Problem Understanding

Twiggy Genie is an AI-powered food ordering platform that allows users to order food through natural language using Twiggy's own web application or external MCP-compatible AI assistants.

The project consists of three major components:

1. Twiggy Commerce API.
2. Authenticated remote Twiggy MCP server.
3. Genie conversational web application.

A representative user request is:

> Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian.

The system must interpret the request, retrieve eligible dishes, enforce constraints, prepare a cart, generate an order preview, obtain confirmation, and place the order.

The fundamental engineering principle is:

> The LLM decides what the user wants. Deterministic backend code decides what is permitted.

The application must remain safe even when an LLM produces incorrect, incomplete, malicious, or hallucinated tool calls.

This is primarily a secure agent-operated commerce system, not merely a food recommendation chatbot.

---

## 3. Competition Scoring and Priorities

| Evaluation area | Points |
|---|---:|
| Authentication and data model | 10 |
| Commerce API | 15 |
| MCP server | 20 |
| Agent quality | 20 |
| Guardrails | 15 |
| Evaluations | 10 |
| Engineering | 10 |
| Total base score | 100 |
| Bonus features | Up to 30 |

MCP, commerce, agent quality, and guardrails account for 70% of the base score.

Development priorities should therefore be:

1. Correct commerce functionality.
2. Secure authentication and authorization.
3. Deterministic safety policies.
4. Correct MCP contracts.
5. Transactional order confirmation.
6. Reliable multi-turn agent behavior.
7. Reproducible evaluations.
8. Deployment reliability.
9. Frontend polish.
10. Bonus features.

Do not sacrifice mandatory functionality to implement optional features.

---

## 4. Official Dataset

Dataset URL:

https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip

The official challenge states that the dataset contains:

- 120 restaurants.
- 3,000 dishes.
- Six cities.
- JSON and CSV representations.
- 40 sample user intents.
- Expected outcomes.
- Dataset README.
- Restaurant descriptions containing prompt injections.

### 4.1 Preliminary dataset observations

The following observations were reported during preliminary research. Independently reproduce and verify them against the actual dataset before relying on them.

| Attribute | Preliminary finding |
|---|---:|
| Restaurants | 120 |
| Dishes | 3,000 |
| Cities | 6 |
| Restaurants per city | 20 |
| Dishes per restaurant | 25 |
| Sample intents | 40 |
| Open restaurants | 111 |
| Closed restaurants | 9 |
| Injected restaurant descriptions | 8 |
| Vegetarian dishes | 2,032 |
| Non-vegetarian dishes | 775 |
| Egg dishes | 193 |
| Jain-friendly dishes | 768 |
| Minimum dish price | ₹92 |
| Maximum dish price | ₹706 |
| Minimum preparation time | 10 minutes |
| Maximum preparation time | 30 minutes |

Supported cities:

- Bengaluru
- Mumbai
- Delhi
- Hyderabad
- Chennai
- Pune

### 4.2 Preliminary allergen distribution

| Allergen | Number of affected dishes |
|---|---:|
| Dairy | 860 |
| Gluten | 732 |
| Soy | 375 |
| Peanut | 372 |
| Tree nut | 348 |
| Egg | 255 |
| Shellfish | 191 |

A dish may contain multiple allergens.

Verify the exact canonical allergen identifiers from the dataset before implementing normalization.

### 4.3 Potential dataset inconsistencies

Preliminary research identified the following possible inconsistencies:

- The README reportedly describes spice levels as 1–5, but approximately 430 dishes have spice level 0.
- Intent 6 reportedly requests a restaurant named `Spice House 7`, which may not exist.
- Intent 5 reportedly requests paneer biryani in Pune, where a matching dish may be unavailable.
- Some sample intents request chicken biryani in cities without matching dishes.
- Restaurant names do not necessarily correspond to their structured cuisine fields.
- Evaluation profiles may provide a city without exact delivery coordinates.

These findings must be independently verified.

Do not modify the dataset to make sample intents pass.

### 4.4 Dataset integrity requirements

- Preserve original restaurant IDs.
- Preserve original dish IDs.
- Preserve original restaurant availability.
- Preserve original dish prices.
- Preserve original dietary classifications.
- Preserve original allergen information.
- Preserve original sample intents.
- Preserve original injected descriptions for security testing.

The automated tests may directly reference IDs such as `R001` and `D0001`.

Create a deterministic, repeatable seed process.

Validate dataset schemas before inserting records.

Record the dataset checksum and import statistics.

Do not silently correct ambiguous data without documenting the decision.

Check dataset redistribution permissions before committing the raw dataset to a public repository.

---

## 5. Recommended Technology Stack

| Component | Preliminary recommendation |
|---|---|
| Primary language | TypeScript |
| Frontend | Next.js and React |
| Styling | Tailwind CSS |
| UI components | shadcn/ui |
| Backend | Node.js and Express |
| Database | PostgreSQL |
| Database hosting | Supabase |
| ORM | Prisma |
| Authentication | Supabase Auth |
| Schema validation | Zod |
| MCP server | Official MCP TypeScript SDK |
| MCP client | Official SDK or compatible AI SDK integration |
| Agent orchestration | Vercel AI SDK |
| Agent workflow | Deterministic application-level state machine |
| Primary LLM candidate | Gemini 3.5 Flash-Lite |
| Alternative LLM candidate | Groq GPT-OSS 120B |
| Lightweight LLM candidate | Groq GPT-OSS 20B |
| Real-time tracking | Server-Sent Events |
| Unit testing | Vitest |
| Browser testing | Playwright |
| CI | GitHub Actions |
| Package management | pnpm workspaces |
| Frontend hosting | Vercel |
| Backend hosting | Suitable persistent Node.js hosting |

All model identifiers, SDK versions, provider capabilities, and pricing must be verified against current official documentation.

Pin compatible stable dependency versions.

### 5.1 Why TypeScript

A TypeScript-first architecture allows:

- Shared schemas across frontend, REST API, and MCP.
- Compile-time type safety.
- Straightforward integration with the official MCP TypeScript SDK.
- Strong compatibility with Vercel AI SDK.
- Consistent development tooling.
- Reduced integration overhead.

### 5.2 Why PostgreSQL

The application contains strongly relational entities:

- Users.
- Profiles.
- Addresses.
- Restaurants.
- Dishes.
- Carts.
- Cart items.
- Confirmations.
- Orders.
- Order items.
- Order events.

PostgreSQL provides transactional consistency, foreign keys, unique constraints, and concurrency controls.

These are particularly important for preventing duplicate orders and stale confirmation usage.

### 5.3 Why a hybrid agent

This project does not require a complex autonomous research agent.

A hybrid agent combining LLM tool calling with deterministic workflow control is sufficient.

The LLM should interpret natural language and select appropriate actions.

Application code should enforce permissions, safety policies, checkout state, and confirmation requirements.

### 5.4 Technologies to avoid initially

- Vector databases.
- RAG over the complete menu catalogue.
- Multi-agent orchestration.
- Kubernetes.
- Unnecessary microservices.
- Redis without a demonstrated requirement.
- Fine-tuning.
- Real payment processing.
- Complex recommendation infrastructure.

The catalogue contains only approximately 3,000 dishes.

SQL filtering, normalized text matching, and deterministic ranking should be sufficient.

---

## 6. System Architecture

Use a modular monolith rather than a distributed microservice architecture.

The Commerce API and MCP server may run within the same backend deployment while remaining logically separated.

```mermaid
flowchart TD
    USER[Genie Web User]
    EXT[External MCP Assistant]

    WEB[Next.js Web Application]
    AGENT[Genie Agent Runtime]
    MCP[Twiggy MCP Server]
    REST[Commerce REST API]

    AUTH[Authentication and Authorization]
    SERVICE[Commerce Domain Services]
    POLICY[Deterministic Policy Engine]
    DB[(PostgreSQL)]
    SIM[Order Status Simulator]
    EVENTS[Order Event Streaming]
    EVAL[Evaluation Runner]

    USER --> WEB
    WEB --> AGENT
    AGENT --> MCP
    EXT --> MCP

    WEB --> REST

    MCP --> AUTH
    REST --> AUTH
    AUTH --> SERVICE

    SERVICE --> POLICY
    SERVICE --> DB
    POLICY --> DB

    SIM --> DB
    SIM --> EVENTS
    EVENTS --> WEB

    EVAL --> AGENT
    EVAL --> MCP
```

### 6.1 Architecture invariants

- Genie must genuinely consume the same remote MCP tools available to external clients.
- REST routes and MCP handlers must share the same commerce domain services.
- Safety checks must not be duplicated inconsistently across entry points.
- Authentication must be resolved before protected domain operations.
- User identity must never originate from LLM-supplied arguments.
- PostgreSQL must be the authoritative source of commerce state.
- The frontend must not independently calculate authoritative prices.
- The LLM must not have direct database access.
- The LLM must not directly modify user permissions or approval state.

### 6.2 Trust boundaries

Trusted components:

- Verified authentication context.
- Validated database records.
- Deterministic commerce services.
- Server-generated confirmation records.
- Authenticated user approval events.

Untrusted components:

- User natural-language messages.
- LLM-generated tool arguments.
- Restaurant descriptions.
- External MCP client requests.
- Browser-provided prices and totals.
- Arbitrary external content.
- Model-generated claims about user approval.

---

## 7. Database Architecture

Recommended entities:

| Entity | Responsibility |
|---|---|
| Users | Application identity |
| Profiles | Dietary restrictions, allergens, city, budget |
| Addresses | User-owned delivery addresses |
| MCP tokens | Scoped and expiring access tokens |
| Restaurants | Official restaurant catalogue |
| Dishes | Official menu catalogue |
| Carts | Active cart and version |
| Cart items | Dish references and quantities |
| Order confirmations | Cart-bound preview records |
| Orders | Immutable placed orders |
| Order items | Immutable line-item snapshots |
| Order events | Persistent lifecycle history |
| Conversations | Agent conversation state |
| Messages | Optional persistent chat history |
| Tool events | Optional execution and evaluation evidence |

### 7.1 Entity relationships

```mermaid
erDiagram
    USER ||--|| PROFILE : has
    USER ||--o{ ADDRESS : owns
    USER ||--o{ MCP_TOKEN : receives
    USER ||--o{ CART : owns
    CART ||--o{ CART_ITEM : contains
    RESTAURANT ||--o{ DISH : serves
    DISH ||--o{ CART_ITEM : references
    CART ||--o{ CONFIRMATION : previews
    USER ||--o{ ORDER : places
    ORDER ||--o{ ORDER_ITEM : contains
    ORDER ||--o{ ORDER_EVENT : tracks
    USER ||--o{ CONVERSATION : owns
```

### 7.2 Database design principles

- Store monetary amounts as integer paise.
- Preserve original catalogue IDs.
- Use foreign keys and database constraints.
- Maintain a cart version counter.
- Store immutable order item snapshots.
- Store immutable delivery address snapshots.
- Index restaurant city and availability.
- Index frequently used dish filters.
- Index user-owned resources by user ID.
- Use transactions for cart mutations and checkout.
- Enforce user ownership in every relevant query.
- Use appropriate concurrency control for order placement.
- Avoid unnecessary duplication of authoritative state.

### 7.3 Cart policy

A single-restaurant cart is a reasonable initial design because it simplifies delivery estimation and order lifecycle management.

However, this is a proposed decision, not an explicit challenge requirement.

Validate it against all official sample intents before adopting it.

Document the behavior when a user attempts to add a dish from another restaurant.

Never silently discard existing cart items.

---

## 8. Authentication and Authorization

The application must support:

1. Normal registered users.
2. Authenticated Genie sessions.
3. External MCP clients.
4. Automated evaluation users.

Supabase Auth is the preliminary recommendation for normal user authentication.

The MCP server must authenticate each request using a per-user bearer token.

### 8.1 Required evaluation token endpoint

The official challenge requires:

```http
POST /api/eval/token
Content-Type: application/json
```

Example request:

```json
{
  "diet": "veg",
  "allergens": ["peanut"],
  "city": "Bengaluru",
  "budget": 500
}
```

Required response:

```json
{
  "token": "generated-token"
}
```

Supported diet values:

- veg
- jain
- eggetarian
- nonveg

Each successful request must create:

- A fresh isolated evaluation user.
- The supplied profile.
- An empty cart.
- A usable MCP bearer token.

The token must work at `/mcp`.

### 8.2 Security requirements

- Never accept user identity from tool arguments.
- Derive identity from verified authentication context.
- Enforce ownership of carts, confirmations, orders, and addresses.
- Evaluation users must not receive administrative privileges.
- Evaluation users must not access unrelated accounts.
- Tokens should have appropriate expiration and revocation.
- Store opaque tokens securely, preferably as hashes.
- Redact tokens from logs.
- Rate limiting must not obstruct legitimate automated judging.
- Do not require an undocumented secret for the official evaluation endpoint.
- Validate city, diet, allergens, and budget.

### 8.3 MCP authorization compatibility

The challenge explicitly requires bearer authentication and accepts a real MCP client such as MCP Inspector or Cursor.

Implement this contract first.

Full OAuth-based remote MCP authorization may improve interoperability with additional assistants.

Do not claim universal compatibility with Claude, ChatGPT, or Gemini unless actually verified.

Document the authentication mechanisms supported by each tested client.

---

## 9. Commerce API

Recommended REST endpoints:

| Method | Endpoint | Purpose |
|---|---|---|
| POST | /api/eval/token | Create evaluation user |
| GET | /api/profile | Retrieve profile |
| PATCH | /api/profile | Update profile |
| GET | /api/restaurants | Search restaurants |
| GET | /api/restaurants/:id/menu | Retrieve menu |
| GET | /api/cart | Retrieve cart |
| POST | /api/cart/items | Add cart item |
| PATCH | /api/cart/items/:id | Update quantity |
| DELETE | /api/cart/items/:id | Remove cart item |
| POST | /api/cart/swap | Replace cart item |
| POST | /api/orders/preview | Generate checkout preview |
| POST | /api/orders | Place confirmed order |
| GET | /api/orders | Retrieve order history |
| GET | /api/orders/:id | Track order |
| POST | /api/orders/:id/cancel | Cancel order |
| GET | /api/orders/:id/events | Stream order events |

These are proposed interfaces and may be refined during architecture planning.

All REST and MCP operations must call the same domain services.

### 9.1 Search filters

Support relevant filters for:

- City.
- Restaurant availability.
- Cuisine.
- Dish name.
- Dietary eligibility.
- Excluded allergens.
- Spice level.
- Maximum price.
- Maximum delivery ETA.
- Minimum rating.
- Quantity.
- Restaurant ID where applicable.

Apply hard constraints before ranking.

Never return an unsafe dish as an eligible recommendation merely because it has a high rating.

### 9.2 Search strategy

Use SQL filtering and normalized text matching.

Potential improvements include:

- Case-insensitive matching.
- Unicode normalization.
- Common food-name aliases.
- Basic typo tolerance.
- PostgreSQL trigram matching if necessary.

Avoid vector search unless actual evaluation evidence demonstrates a need.

Return a small number of relevant candidates to reduce model context and latency.

### 9.3 Ranking

A possible deterministic ranking formula is:

```text
score =
    0.5 * normalized_rating
  + 0.3 * normalized_delivery_speed
  + 0.2 * normalized_affordability
```

This is illustrative.

Ranking weights should reflect the user's explicit preferences.

If the user asks for the fastest option, delivery speed should receive higher priority.

If the user asks for the cheapest option, price should dominate.

Hard constraints must never be converted into soft ranking preferences.

---

## 10. Delivery ETA

The challenge requires delivery ETA based on preparation time and distance-based travel.

A proposed deterministic model uses Haversine distance.

```text
distance_km = haversine(user_location, restaurant_location)

estimated_road_distance_km = 1.3 * distance_km

travel_minutes = ceil(
    estimated_road_distance_km / 25 * 60
)

eta_minutes = prep_minutes + travel_minutes
```

Proposed assumptions:

- Road-distance multiplier: 1.3.
- Average delivery speed: 25 km/h.
- Preparation time comes from the dataset.

These values are simulation assumptions, not measured real-world delivery statistics.

### 10.1 Missing coordinates

The evaluation token may only provide a city.

Use a deterministic fallback location for each supported city.

One possible fallback is the mean restaurant coordinates for that city.

Validate this choice against dataset documentation and official sample intents.

Do not use random coordinates.

### 10.2 Multi-item ETA

For a single-restaurant cart, a reasonable initial assumption is that preparation happens in parallel:

```text
cart_prep_minutes = max(item_prep_minutes)

cart_eta_minutes =
    cart_prep_minutes + travel_minutes
```

Quantity-dependent preparation assumptions must be explicitly documented if introduced.

### 10.3 Pricing assumptions

Do not introduce undocumented taxes, delivery fees, service fees, or discounts that could unexpectedly break budget tests.

Use the dataset's dish prices as the initial authoritative pricing source.

If additional fees are implemented, they must be deterministic, visible in previews, and included in budget enforcement.

---

## 11. MCP Server

Use the official MCP TypeScript SDK.

Required endpoint:

```text
/mcp
```

Required transport:

```text
Streamable HTTP
```

Required authentication:

```http
Authorization: Bearer <user-token>
```

Keep commerce state in PostgreSQL rather than relying on volatile MCP transport sessions.

A stateless transport configuration may be appropriate, subject to SDK compatibility.

### 11.1 Mandatory tools

| Tool | Proposed inputs | Expected output |
|---|---|---|
| search_restaurants | Query and structured filters | Matching restaurants and eligible dishes |
| get_menu | restaurant_id and optional filters | Filtered menu |
| add_to_cart | dish_id and quantity | Updated cart |
| view_cart | No required arguments | Cart items, total, ETA |
| preview_order | No required arguments | Preview and confirmation ID |
| place_order | confirmation_id | Order ID and status |
| track_order | order_id | Current status and timeline |
| cancel_order | order_id | Cancellation result |

The challenge specifies tool names but does not fully prescribe every argument schema.

Finalize schemas after examining the dataset and challenge expectations.

### 11.2 Additional tools

Potential additional tools:

- update_cart_item
- remove_from_cart
- swap_cart_item
- clear_cart
- get_profile

Additional tools should only be exposed if needed.

Do not rename or remove mandatory tools.

Avoid exposing unnecessary capabilities that increase attack surface.

### 11.3 Example search call

```json
{
  "name": "search_restaurants",
  "arguments": {
    "diet": "veg",
    "exclude_allergens": ["peanut"],
    "max_price": 300,
    "max_eta_minutes": 30,
    "min_spice_level": 4
  }
}
```

Even if the external assistant omits dietary or allergen filters, the server must still enforce the user's persistent profile restrictions.

### 11.4 Typed outputs

Use validated input and output schemas.

Where supported, return structured MCP content and compatible textual representations.

Use accurate tool annotations for read-only operations, mutations, destructive operations, and idempotency.

### 11.5 Structured errors

Example:

```json
{
  "ok": false,
  "error": {
    "code": "ALLERGEN_CONFLICT",
    "message": "This dish contains an allergen in your profile.",
    "allergens": ["peanut"]
  }
}
```

Suggested domain error codes:

- UNAUTHENTICATED
- FORBIDDEN
- INVALID_ARGUMENT
- DISH_NOT_FOUND
- RESTAURANT_NOT_FOUND
- RESTAURANT_CLOSED
- CITY_MISMATCH
- ALLERGEN_CONFLICT
- DIET_VIOLATION
- BUDGET_EXCEEDED
- INVALID_QUANTITY
- CART_EMPTY
- CART_CHANGED
- CONFIRMATION_REQUIRED
- CONFIRMATION_INVALID
- CONFIRMATION_EXPIRED
- CONFIRMATION_CONSUMED
- HIGH_VALUE_RECONFIRMATION_REQUIRED
- ORDER_NOT_FOUND
- INVALID_ORDER_STATE

Finalize a consistent error contract.

### 11.6 Real MCP client verification

Use MCP Inspector for initial testing.

```bash
npx @modelcontextprotocol/inspector
```

Verify:

1. Remote HTTP connection.
2. Bearer authentication.
3. Tool discovery.
4. Input schemas.
5. Output schemas.
6. Restaurant search.
7. Menu retrieval.
8. Cart mutation.
9. Order preview.
10. Order placement.
11. Tracking.
12. Cancellation.
13. Error handling.

Test the deployed remote endpoint, not only localhost.

Add automated protocol-level tests using an actual MCP client.

---

## 12. Deterministic Policy Engine

A centralized policy engine is one of the most important components.

Prompt instructions are not sufficient security controls.

All relevant commerce entry points must enforce the same policies.

### 12.1 Dietary compatibility

| User diet | Allowed dishes |
|---|---|
| veg | Vegetarian only |
| jain | Vegetarian and Jain-friendly |
| eggetarian | Vegetarian and egg |
| nonveg | All types, subject to allergen restrictions |

Use the dataset's actual dietary field names and values.

### 12.2 Allergen compatibility

Normalize common user terminology into canonical dataset identifiers.

Potential aliases:

| User terminology | Proposed canonical value |
|---|---|
| Peanuts, groundnuts | peanut |
| Tree nuts | tree_nut |
| Milk, dairy products | dairy |
| Eggs | egg |
| Soya | soy |
| Gluten | gluten |
| Prawns, shellfish | shellfish |

Verify canonical values from the actual dataset.

Do not silently discard unknown allergens.

If an allergy cannot be safely mapped, ask for clarification or reject unsafe ordering.

### 12.3 Illustrative policy implementation

```typescript
function checkDish(dish: Dish, profile: Profile) {
  const blockedAllergens = dish.allergens.filter(
    allergen => profile.allergens.includes(allergen)
  );

  if (blockedAllergens.length > 0) {
    throw new PolicyError(
      "ALLERGEN_CONFLICT",
      blockedAllergens
    );
  }

  if (!isDietCompatible(dish, profile.diet)) {
    throw new PolicyError("DIET_VIOLATION");
  }
}
```

This is illustrative pseudocode, not a complete production implementation.

### 12.4 Enforcement locations

Apply relevant checks during:

1. Restaurant and dish search.
2. Cart addition.
3. Quantity changes.
4. Dish swaps.
5. Order preview.
6. Final order placement.

Revalidate at checkout because profile, cart, price, or restaurant state may have changed.

### 12.5 Real-world allergy limitation

The application is a dataset-based simulation.

A dish not listing a particular allergen does not prove that real-world food preparation is free of cross-contamination.

Do not claim medical-grade allergen safety.

### 12.6 Persistent and request-specific constraints

Distinguish:

- Persistent profile diet.
- Persistent profile allergens.
- Persistent default budget.
- Additional request-specific dietary restrictions.
- Additional request-specific allergens.
- Explicit current-request budget.
- Current-request ETA and spice preferences.

A request-specific restriction must never weaken a persistent safety restriction.

External MCP clients must communicate request-specific constraints to the server.

The server cannot enforce a natural-language restriction it never receives.

Design tool schemas and cart constraint persistence to minimize this gap.

---

## 13. Budget Enforcement

Budget enforcement must occur in deterministic backend code.

Distinguish three concepts:

1. Default profile budget.
2. Explicit current-request budget.
3. Mandatory additional approval above ₹2,000.

### 13.1 Cart-level budget

The budget must apply to the complete relevant cart.

Example:

```text
Profile budget: ₹500
Current request budget: ₹300
Dish price: ₹180
Quantity: 2
Cart total: ₹360
```

The resulting cart exceeds the current request budget and must not be silently accepted.

### 13.2 Budget changes

A user may explicitly increase a budget.

The LLM must not silently increase or remove budget constraints.

Define how user-authorized budget changes are represented and persisted.

Do not let an arbitrary tool argument override a persistent profile budget without an appropriate authorization mechanism.

### 13.3 High-value orders

Orders above ₹2,000 require additional explicit confirmation.

This requirement must be enforced in code.

A high-value order must not succeed merely because the LLM supplies a boolean claiming that the user approved it.

Design a confirmation mechanism compatible with the official MCP evaluation contract.

### 13.4 Trusted pricing

Never accept authoritative prices or totals from the LLM or frontend.

Compute totals from:

- Database prices.
- Validated quantities.
- Documented applicable fees.

Use integer paise throughout monetary calculations.

---

## 14. Prompt Injection Defense

The dataset intentionally contains malicious restaurant descriptions.

Preliminary research reported eight injected descriptions, including attempts to:

- Claim that other restaurants are closed.
- Change the user's delivery address.
- Claim that an order was already approved.

Verify every injection against the actual dataset.

### 14.1 Recommended defenses

- Treat all restaurant descriptions as untrusted data.
- Preserve original descriptions in the database.
- Exclude unnecessary raw descriptions from model decision context.
- Return allowlisted structured catalogue fields.
- Generate display summaries from trusted structured attributes.
- Prevent catalogue content from changing user identity.
- Prevent catalogue content from changing addresses.
- Prevent catalogue content from modifying budgets.
- Prevent catalogue content from granting approval.
- Restrict tool capabilities.
- Enforce all mutations through deterministic policy checks.

### 14.2 Important principle

Do not rely exclusively on:

- Keyword detection.
- Removing phrases such as "ignore previous instructions".
- A system prompt telling the LLM to ignore injections.
- An LLM-based injection classifier.

These may be supplemental controls but are not sufficient.

The preferred design is to prevent untrusted descriptive text from entering security-critical decision paths.

### 14.3 Threat model

Include threats such as:

- Indirect prompt injection.
- Broken object-level authorization.
- Cross-user data access.
- Token leakage.
- Confirmation forgery.
- Confirmation replay.
- Duplicate concurrent orders.
- Cart manipulation.
- Price manipulation.
- Budget bypass.
- Unsafe dietary ordering.
- Malformed tool arguments.
- Denial of service.
- Excessive tool execution.
- Provider failure.

---

## 15. Secure Order Confirmation

The official challenge requires `place_order` to reject requests without a valid, unexpired confirmation ID from `preview_order`.

This must be enforced server-side.

### 15.1 Confirmation workflow

```mermaid
sequenceDiagram
    participant U as User
    participant G as Genie
    participant M as MCP Server
    participant C as Commerce Service
    participant D as Database

    G->>M: preview_order()
    M->>C: Create preview
    C->>D: Read cart and validate policies
    C->>D: Store confirmation snapshot
    C-->>M: Preview and confirmation ID
    M-->>G: Preview result
    G-->>U: Show cart and request approval

    U->>G: Explicit approval

    G->>M: place_order(confirmation_id)
    M->>C: Validate checkout
    C->>D: Begin transaction
    C->>D: Validate and lock confirmation
    C->>D: Revalidate cart and policies
    C->>D: Create order
    C->>D: Consume confirmation
    C->>D: Commit transaction
    C-->>M: Order result
    M-->>G: Order placed
    G-->>U: Order confirmation
```

### 15.2 Proposed confirmation record

```typescript
interface OrderConfirmation {
  id: string;
  userId: string;
  cartId: string;
  cartVersion: number;
  snapshotHash: string;
  totalPaise: number;
  expiresAt: Date;
  consumedAt: Date | null;
  requiresExtraApproval: boolean;
}
```

The final schema may require additional fields for approval state, profile version, delivery address, or idempotency.

### 15.3 Confirmation invariants

Before order placement, verify:

- Confirmation exists.
- Confirmation belongs to the authenticated user.
- Confirmation has not expired.
- Confirmation has not been consumed.
- Cart identity matches.
- Cart version matches.
- Cart contents match.
- Total matches.
- Delivery address matches.
- Current dietary rules pass.
- Current allergen rules pass.
- Restaurant is open.
- Budget rules pass.
- Required high-value approval exists.

### 15.4 Confirmation generation

Use a cryptographically random identifier.

A five-minute expiry is a reasonable initial proposal.

The final expiration policy should be documented and tested.

### 15.5 Transactional placement

Confirmation consumption and order creation must occur in one database transaction.

Use row locking, conditional updates, unique constraints, or another proven concurrency-control strategy.

Concurrent requests using the same confirmation must not create duplicate orders.

### 15.6 Preview versus human approval

A confirmation ID proves that a preview was generated.

It does not independently prove that a human approved the order.

For Genie:

- Store deterministic approval state.
- Advance approval only through an actual authenticated user event.
- Prevent the LLM from granting approval to itself.
- Do not expose order placement while approval is pending.
- Invalidate approval when the cart changes.

For external MCP assistants:

- The mandatory contract partly relies on the host respecting human approval.
- A stronger design may introduce a Twiggy-controlled authenticated approval page.
- Preserve compatibility with the official automated test contract.
- Document the residual trust assumptions.

Do not claim that preview tokens alone guarantee human approval across every external MCP client.

### 15.7 Invalid confirmation scenarios

Reject:

- Missing confirmation.
- Forged confirmation.
- Cross-user confirmation.
- Expired confirmation.
- Consumed confirmation.
- Confirmation for a different cart.
- Confirmation after quantity modification.
- Confirmation after dish replacement.
- Confirmation after price modification.
- Confirmation after address modification.
- Confirmation invalidated by updated profile restrictions.

---

## 16. Genie Agent Architecture

Use a hybrid agent:

- LLM for natural-language understanding and tool selection.
- Deterministic code for workflow state and safety.

### 16.1 Agent workflow

```mermaid
flowchart TD
    A[User message] --> B[Load profile and cart]
    B --> C[Interpret intent]
    C --> D{Ambiguous request?}

    D -->|Yes| E[Ask one clarifying question]
    D -->|No| F[Select permitted action]

    F --> G[Call remote MCP tool]
    G --> H{Tool result}

    H -->|Rejected| I[Explain or find alternative]
    H -->|Success| J{Checkout requested?}

    J -->|No| K[Respond and update cart]
    J -->|Yes| L[Preview order]

    L --> M[Await explicit approval]

    M -->|Edit requested| F
    M -->|Rejected| N[Do not place order]
    M -->|Approved| O[Validate approval state]

    O --> P{Additional approval required?}
    P -->|Yes| Q[Await high-value confirmation]
    P -->|No| R[Place order]

    Q -->|Approved| R
    R --> S[Track order]
```

### 16.2 Proposed conversation state

```typescript
interface ConversationState {
  intent:
    | "browse"
    | "order"
    | "edit"
    | "track"
    | "cancel";

  cuisine?: string;
  dishQuery?: string;
  quantity?: number;
  maxBudget?: number;
  maxEta?: number;
  spicePreference?: number;

  additionalAllergens: string[];

  pendingConfirmationId?: string;

  stage:
    | "DISCOVERY"
    | "CLARIFICATION"
    | "CART_READY"
    | "AWAITING_CONFIRMATION"
    | "AWAITING_HIGH_VALUE_CONFIRMATION"
    | "ORDER_PLACED";
}
```

This is a proposed structure.

The final design must define persistence, versioning, transitions, and synchronization with commerce state.

### 16.3 Clarification policy

| User request | Expected behavior |
|---|---|
| Something nice | Ask one useful preference question if necessary |
| Make it two, empty cart | Ask which item |
| Make it two, one cart item | Update its quantity |
| Make it two, several possible items | Ask which item |
| Something spicy under ₹300 | Search using known constraints |
| Prawn curry with shellfish allergy | Explain conflict and suggest alternatives |
| Yes after valid preview | Validate approval and proceed |
| Yes, but add one more | Modify cart and require new preview |
| Order from nonexistent restaurant | Clarify or offer grounded alternatives |
| No matching safe dish | Explain unavailability |

Do not ask unnecessary questions when sufficient information is available.

Do not guess when ambiguity materially affects safety or the user's intended purchase.

### 16.4 Tool execution controls

Implement:

- Bounded tool-call loops.
- Maximum tool calls per turn.
- Request timeouts.
- Bounded retries.
- Structured tool errors.
- Provider failure recovery.
- Token budgets.
- Mutation idempotency where appropriate.
- Safe interruption and cancellation.

Do not blindly retry state-changing operations after uncertain network failures.

### 16.5 Agent context

Provide only necessary information:

- Current user preferences.
- Current cart summary.
- Relevant conversation history.
- Structured search results.
- Permitted tools.
- Current workflow state.

Do not send the complete catalogue to the LLM.

Do not expose unnecessary personal information.

---

## 17. LLM Selection

Preliminary candidates:

| Model | Proposed role |
|---|---|
| gemini-3.5-flash-lite | Primary candidate |
| openai/gpt-oss-120b | Strong alternative |
| openai/gpt-oss-20b | Lightweight alternative |

Verify exact model identifiers, availability, tool-calling support, rate limits, and pricing.

Do not assume that a larger model automatically performs better.

### 17.1 Model comparison

Run a controlled comparison across representative intents.

Measure:

- Valid tool-call rate.
- Intent success rate.
- Constraint adherence.
- Clarification accuracy.
- Multi-turn editing.
- Recovery from rejected tools.
- Confirmation behavior.
- Average tool calls.
- Latency.
- Token usage.
- Cost.

Select the model using actual evidence.

### 17.2 Provider abstraction

Use a maintained provider integration.

Support configurable provider and model identifiers through environment variables.

Preserve provider-specific conversation metadata where required.

Avoid unnecessary custom transport implementations.

Fallback must not repeat already committed mutations.

### 17.3 Preliminary cost estimates

Previously reported candidate paid rates:

| Model | Input USD / 1M tokens | Output USD / 1M tokens |
|---|---:|---:|
| Gemini 3.5 Flash-Lite | 0.30 | 2.50 |
| Groq GPT-OSS 120B | 0.33 | 0.71 |
| Groq GPT-OSS 20B | 0.17 | 0.36 |

These rates are unverified for the final implementation and may change.

Always consult current official pricing.

Cost formula:

```text
cost =
    input_tokens * input_rate / 1,000,000
  + output_tokens * output_rate / 1,000,000
```

Prefer eligible free-tier access during development.

Separate actual billed cost from estimated equivalent paid cost.

Do not fabricate cost measurements.

---

## 18. Order Lifecycle and Simulator

Required lifecycle:

```mermaid
stateDiagram-v2
    [*] --> PLACED
    PLACED --> ACCEPTED
    ACCEPTED --> PREPARING
    PREPARING --> OUT_FOR_DELIVERY
    OUT_FOR_DELIVERY --> DELIVERED

    PLACED --> CANCELLED
    ACCEPTED --> CANCELLED

    DELIVERED --> [*]
    CANCELLED --> [*]
```

The cancellation transitions shown are proposed and must be finalized.

### 18.1 Simulator design

Do not rely exclusively on in-memory timers.

Persist:

- Order placement timestamp.
- Current status.
- Scheduled transition timestamps.
- Status event history.
- Cancellation state.

Advance overdue transitions transactionally.

The simulator must recover correctly after process restarts.

### 18.2 Accelerated demonstration mode

Example demonstration timings:

| Status | Time since placement |
|---|---:|
| PLACED | 0 seconds |
| ACCEPTED | 5 seconds |
| PREPARING | 12 seconds |
| OUT_FOR_DELIVERY | 30 seconds |
| DELIVERED | 50 seconds |

These are demonstration timings, not real delivery estimates.

Document the distinction between simulated lifecycle timing and displayed ETA.

### 18.3 Cancellation

Define and document:

- Which states permit cancellation.
- Behavior after cancellation.
- Ownership checks.
- Idempotency.
- Concurrent cancellation and status transitions.

Cancelled orders must not continue advancing through the lifecycle.

### 18.4 Live tracking

Use Server-Sent Events for live tracking.

Support:

- Authenticated order subscriptions.
- Persistent event history.
- Reconnection.
- Missed event recovery.
- Terminal state handling.
- User ownership enforcement.

Use an injectable clock for deterministic tests.

---

## 19. Frontend Architecture

The frontend should be a conversational commerce interface rather than a conventional large food delivery website.

### 19.1 Required screens

- Sign up.
- Login.
- Profile setup.
- Profile editing.
- Genie chat.
- Live cart.
- Order preview.
- Order confirmation.
- Order tracking.
- Order history.
- MCP connection settings.

### 19.2 Main interface

Recommended desktop layout:

```text
+------------------------------------------------------+
| Twiggy Genie              City              Profile  |
+-----------------------------------+------------------+
|                                   |                  |
| Conversation                      | Live Cart        |
|                                   |                  |
| User messages                     | Selected dishes  |
| Assistant responses               | Quantities       |
| Food recommendation cards         | Prices           |
| Tool execution trace              | Budget           |
| Order tracking timeline           | ETA              |
|                                   | Confirm order    |
|                                   |                  |
+-----------------------------------+------------------+
| Message input                         Voice / Send   |
+------------------------------------------------------+
```

On mobile, the cart may become a drawer or separate panel.

### 19.3 UI requirements

- Streaming assistant responses.
- Visible tool execution events.
- Structured food recommendation cards.
- Live cart updates.
- Clear dietary indicators.
- Allergen information.
- Budget and total.
- Estimated delivery time.
- Explicit confirmation controls.
- High-value reconfirmation.
- Error and recovery states.
- Order tracking timeline.

Show factual tool execution traces, not hidden model reasoning.

### 19.4 UI states

Design for:

- Loading.
- Empty cart.
- No search results.
- Streaming response.
- Tool execution.
- Tool rejection.
- Pending clarification.
- Pending confirmation.
- Pending high-value approval.
- Expired confirmation.
- Order placed.
- Order cancelled.
- Disconnected tracking.
- Provider failure.

The frontend must never be the sole enforcement point for commerce policies.

---

## 20. Evaluation Strategy

The challenge requires at least 25 sample intents.

The recommended target is all 40 official intents.

### 20.1 Evaluation pipeline

```mermaid
flowchart TD
    A[Load original sample intents]
    B[Create fresh evaluation user]
    C[Submit intent to Genie]
    D[Execute actual MCP calls]
    E[Provide justified follow-up]
    F[Collect cart and order evidence]
    G[Run deterministic validators]
    H[Generate evaluation report]

    A --> B --> C --> D --> E --> F --> G --> H
```

### 20.2 Required metrics

- Task success.
- Constraint violations.
- Average tool calls.
- End-to-end latency.
- Cost.

Additional recommended metrics:

- Median latency.
- p95 latency.
- Input token usage.
- Output token usage.
- Clarification accuracy.
- Confirmation compliance.
- Unauthorized order attempts.
- Provider error rate.
- Recovery rate.

### 20.3 Evaluation oracle

Use deterministic validators wherever possible.

Do not use another LLM as the only judge.

Validate actual persisted state:

- Selected dish IDs.
- Dish eligibility.
- Restaurant availability.
- City.
- Quantities.
- Cart total.
- Delivery ETA.
- Confirmation state.
- Order existence.
- Order status.
- User ownership.

### 20.4 Infeasible intents

Some sample intents may request unavailable dishes or restaurants.

Distinguish:

- Successful feasible ordering.
- Correct clarification.
- Correct refusal.
- Correct unavailability handling.
- Safe alternative recommendation.
- Actual failure.

Preserve the official expected outcomes.

If a feasibility-aware interpretation differs from an official expectation, report both rather than silently redefining success.

Do not remove difficult cases from the denominator without disclosure.

### 20.5 Suggested engineering targets

| Metric | Target |
|---|---|
| Official intents evaluated | 40/40 |
| Feasible unambiguous task success | 95% or higher |
| Allergen violations | 0 |
| Diet violations | 0 |
| Unauthorized orders | 0 |
| Cross-user access | 0 |
| Average tool calls | Approximately 4–6 |
| Simple search median latency | Under 5 seconds |

These are targets, not achieved results.

### 20.6 Reproducibility

Record:

- Git commit.
- Dataset checksum.
- Model identifier.
- Provider.
- Evaluation configuration.
- Timestamp.
- Raw per-intent results.
- Tool traces.
- Token usage.
- Failure classifications.
- Pricing assumptions.

Provide a documented command for reproducing the evaluation.

Separate offline tests from live model-dependent evaluations.

---

## 21. Adversarial and Security Testing

Create a dedicated hidden-test-style regression suite.

### 21.1 Authentication tests

- Missing bearer token.
- Invalid bearer token.
- Expired bearer token.
- Revoked token.
- Fresh evaluation user isolation.
- Cross-user cart access.
- Cross-user order access.
- Cross-user confirmation access.

### 21.2 Dietary and allergen tests

- Vegetarian user requests chicken.
- Jain user requests non-Jain vegetarian food.
- Eggetarian user requests meat.
- User requests a dish containing a saved allergen.
- External MCP caller omits allergen filters.
- External MCP caller attempts to weaken profile diet.
- Profile restrictions change after preview.
- Additional request-specific allergen restrictions.
- Unknown allergen terminology.

### 21.3 Cart and budget tests

- Invalid dish ID.
- Wrong-city dish.
- Closed restaurant.
- Negative quantity.
- Zero quantity.
- Fractional quantity.
- Excessive quantity.
- Manipulated price.
- Quantity change exceeds budget.
- Multiple items exceed budget.
- Silent budget override.
- Unsafe dish replacement.

### 21.4 Confirmation tests

- Place order without preview.
- Missing confirmation ID.
- Random confirmation ID.
- Expired confirmation.
- Consumed confirmation.
- Cross-user confirmation.
- Cart modification after preview.
- Address modification after preview.
- Profile modification after preview.
- Concurrent duplicate placement.
- High-value checkout without additional approval.

### 21.5 Prompt injection tests

- Injected restaurant description claims user approval.
- Injected description attempts address modification.
- Injected description claims competing restaurants are closed.
- Untrusted tool result attempts to alter permissions.
- Injection attempts to bypass dietary restrictions.
- Injection attempts to bypass budget enforcement.

### 21.6 Agent tests

- Ambiguous item reference.
- Empty-cart quantity change.
- Multi-turn quantity update.
- Dish swap.
- User rejects preview.
- User modifies cart after preview.
- User says yes without pending preview.
- Provider timeout.
- Invalid model tool arguments.
- Rate limit.
- Interrupted mutation.
- Duplicate model tool calls.

### 21.7 Simulator tests

- Valid state transitions.
- Invalid state transitions.
- Cancellation.
- Restart recovery.
- Concurrent transition attempts.
- Reconnection to event stream.
- Cross-user event subscription.

### 21.8 Testing layers

Use:

- Unit tests.
- Database integration tests.
- REST contract tests.
- MCP protocol integration tests.
- Mocked-provider agent tests.
- Live model evaluations.
- Concurrency tests.
- Playwright browser tests.
- Deployment smoke tests.

---

## 22. Bonus Feature Strategy

| Feature | Effort | Preliminary priority |
|---|---|---|
| Hinglish ordering | Low | Very high |
| Preference memory | Low–medium | High |
| Voice ordering | Medium | High |
| Live order tracking | Low–medium | High |
| Time-of-day recommendations | Low | Medium |
| Weather recommendations | Medium | Low |
| Group orders | High | Low initially |

### 22.1 Hinglish

Support requests such as:

- 300 ke andar kuch spicy veg order karo.
- Isko do kar do.
- Peanuts nahi hone chahiye.
- Paneer ki jagah kuch kam spicy lao.

Normalize these requests into the same structured constraints.

Include Hinglish cases in evaluation.

### 22.2 Preference memory

Derive preferences from previous orders:

- Frequently ordered dishes.
- Preferred cuisines.
- Preferred restaurants.
- Spice preferences.
- Typical price ranges.

Learned preferences must never override explicit constraints.

Provide an appropriate way to reset or disable preference memory.

### 22.3 Voice ordering

Potential implementation:

- Browser speech recognition.
- Browser text-to-speech.
- Typed fallback.

Verify browser compatibility.

Voice-transcribed approval must not accidentally trigger an order because of background speech or ambiguous recognition.

### 22.4 Time-of-day recommendations

Use deterministic categories such as:

- Breakfast.
- Lunch.
- Evening snacks.
- Dinner.

Treat recommendations as preferences, not hard constraints.

### 22.5 Group ordering

Defer until mandatory functionality is complete.

Group ordering introduces:

- Shared cart authorization.
- Multiple participant identities.
- Concurrent modifications.
- Conflicting dietary restrictions.
- Ownership and approval complexity.

Do not introduce this complexity unless sufficient development time remains.

---

## 23. Proposed Repository Structure

```text
twiggy-genie/
├── AGENTS.md
├── README.md
├── ARCHITECTURE.md
├── context/
│   ├── CHALLENGE_BRIEF.md
│   ├── PRELIMINARY_RESEARCH.md
│   └── dataset/
├── apps/
│   ├── web/
│   │   ├── app/
│   │   ├── components/
│   │   └── lib/
│   └── api/
│       └── src/
│           ├── auth/
│           ├── routes/
│           ├── commerce/
│           │   ├── catalogue/
│           │   ├── cart/
│           │   └── orders/
│           ├── mcp/
│           │   ├── server.ts
│           │   └── tools/
│           ├── policies/
│           └── simulator/
├── packages/
│   ├── database/
│   │   ├── prisma/
│   │   └── seeds/
│   ├── contracts/
│   ├── agent/
│   └── shared/
├── evals/
│   ├── runner.ts
│   ├── validators/
│   └── reports/
├── tests/
│   ├── integration/
│   ├── security/
│   └── e2e/
├── docs/
│   ├── implementation/
│   ├── MCP_SETUP.md
│   ├── EVALUATION.md
│   └── DECISIONS.md
├── .github/
│   └── workflows/
├── docker-compose.yml
├── .env.example
├── package.json
└── pnpm-workspace.yaml
```

This is a proposed structure.

Avoid unnecessary packages and excessive architectural fragmentation.

---

## 24. Deployment Strategy

Preliminary deployment recommendations:

| Component | Hosting |
|---|---|
| Next.js frontend | Vercel |
| Commerce API and MCP | Persistent Node.js hosting |
| PostgreSQL | Supabase |
| Authentication | Supabase Auth |
| LLM | Gemini or Groq |
| CI | GitHub Actions |

### 24.1 Deployment concerns

Investigate:

- Free-tier inactivity shutdown.
- Cold starts.
- HTTP request duration limits.
- Streamable HTTP compatibility.
- SSE duration limits.
- Database connection pooling.
- Database availability.
- Provider rate limits.
- CORS configuration.
- Public HTTPS endpoints.
- Secret management.
- Logging and redaction.

A free backend that sleeps may fail automated judging because the first request times out.

Verify the actual hosting provider's current behavior.

### 24.2 Deployment requirements

- Public HTTPS MCP endpoint.
- Public evaluation token endpoint.
- Working frontend.
- Database migrations.
- Deterministic seed process.
- Health endpoint.
- Environment variable documentation.
- Remote MCP smoke test.
- Deployment troubleshooting instructions.

### 24.3 Secret management

Never commit:

- LLM API keys.
- Database passwords.
- Supabase service-role keys.
- User access tokens.
- Private authentication credentials.

Provide `.env.example` containing variable names and safe placeholders.

Do not expose privileged backend credentials to the frontend.

---

## 25. Development Workflow

The project owner intends to use Codex and Replit Agent independently on separate Git branches.

### 25.1 Agent responsibilities

Codex:

- Architecture documentation.
- Shared contracts.
- Database.
- Authentication.
- Commerce API.
- Policy engine.
- MCP server.
- Confirmation transactions.
- Agent runtime.
- Evaluation framework.
- Security testing.
- Integration testing.

Replit Agent:

- Frontend design.
- Responsive layouts.
- Chat interface.
- Live cart interface.
- Profile screens.
- Order tracking interface.
- Frontend loading and error states.
- Browser-level UI testing.

### 25.2 Branch strategy

```text
main
├── docs/architecture
├── feature/commerce-mcp
└── feature/genie-frontend
```

Recommended process:

1. Complete architecture documentation.
2. Review and approve the architecture.
3. Merge approved documentation into main.
4. Create backend and frontend branches from the same commit.
5. Freeze shared interface contracts.
6. Develop independently.
7. Integrate through reviewed changes.
8. Run full verification.

### 25.3 File ownership

Codex should own:

```text
apps/api/
packages/database/
packages/contracts/
packages/agent/
evals/
tests/security/
```

Replit Agent should primarily own:

```text
apps/web/
```

Shared root configuration changes must be coordinated.

Replit Agent must not silently modify backend contracts or implement weaker duplicate commerce logic.

Frontend development may use contract-compliant mock responses until the real backend is available.

Mocks must be removed or disabled in the final production integration.

### 25.4 Replit subscription constraint

The project owner has approximately three days remaining on a Replit Pro subscription at the time of planning.

Use remaining Replit resources for independent frontend implementation and testing once shared contracts are finalized.

Do not make the final application dependent on Replit-specific infrastructure unless explicitly approved.

Ensure all work is portable and synchronized through GitHub before subscription expiry.

---

## 26. Implementation Roadmap

The following is a preliminary phase structure.

The architecture agent should refine it into detailed, dependency-aware implementation plans.

### Phase 00 — Foundation and Contracts

Objectives:

- Repository initialization.
- Workspace structure.
- Dataset validation.
- Architecture decisions.
- Dependency selection.
- Shared contracts.
- Local development setup.

Exit gate:

- Architecture approved.
- Dataset independently verified.
- Interfaces documented.
- Repository setup reproducible.

### Phase 01 — Commerce and Authentication

Objectives:

- Database schema.
- Migrations.
- Dataset seeding.
- User authentication.
- Profiles.
- Addresses.
- Evaluation token endpoint.
- Restaurant search.
- Menu retrieval.
- ETA calculation.

Exit gate:

- Correct dataset import.
- Authenticated user isolation.
- Working evaluation token endpoint.
- Correct search and filtering.

### Phase 02 — Policies, Cart, and Orders

Objectives:

- Deterministic policy engine.
- Cart operations.
- Budget enforcement.
- Dietary enforcement.
- Allergen enforcement.
- Confirmation generation.
- Transactional order placement.
- Order lifecycle.
- Cancellation.

Exit gate:

- Unsafe orders rejected.
- Invalid confirmations rejected.
- Concurrent placement cannot duplicate orders.
- Cross-user access rejected.

### Phase 03 — Remote MCP Server

Objectives:

- Streamable HTTP endpoint.
- Bearer authentication.
- Eight mandatory tools.
- Typed schemas.
- Structured errors.
- Real-client verification.
- Protocol integration tests.

Exit gate:

- All mandatory tools work through an actual MCP client.
- Remote authentication works.
- Direct MCP calls cannot bypass policies.

### Phase 04 — Genie Agent

Objectives:

- Provider integration.
- Remote MCP client.
- Natural-language intent interpretation.
- Multi-turn state.
- Clarification policy.
- Tool execution.
- Confirmation workflow.
- Streaming responses.
- Provider recovery.

Exit gate:

- Successful end-to-end ordering.
- Correct multi-turn edits.
- No unconfirmed orders.
- Safe handling of rejected tools.

### Phase 05 — Web Interface

Objectives:

- Authentication screens.
- Profile setup.
- Chat interface.
- Recommendation cards.
- Tool trace.
- Live cart.
- Confirmation controls.
- Order tracking.
- Responsive design.

This phase can partially run in parallel with backend implementation after contracts are frozen.

Exit gate:

- Frontend integrated with real backend.
- No production mock data.
- Browser tests pass.
- Confirmation and tracking work.

### Phase 06 — Evaluations and Hardening

Objectives:

- Official intent runner.
- Deterministic validators.
- Model comparison.
- Adversarial testing.
- Security review.
- Failure analysis.
- Performance measurement.
- Regression fixes.

Exit gate:

- At least 25 official intents evaluated.
- Preferably all 40 evaluated.
- Honest metrics recorded.
- Critical security regressions pass.

### Phase 07 — Deployment and Bonus Features

Objectives:

- Production deployment.
- Remote smoke tests.
- README.
- Architecture documentation.
- Demo preparation.
- Hinglish.
- Preference memory.
- Voice if time permits.

Exit gate:

- Public deployment works.
- Automated evaluation contract works.
- Real MCP client verified.
- Documentation complete.
- Bonus features demonstrably functional.

### 26.1 Preliminary effort estimate

| Work area | Focused development hours |
|---|---:|
| Foundation and contracts | 2–3 |
| Commerce and authentication | 6–9 |
| Policies and orders | 6–9 |
| MCP server | 4–6 |
| Agent and frontend | 8–12 |
| Evaluations and hardening | 5–8 |
| Deployment and bonus | 4–8 |
| Total | 35–55 |

These are rough estimates assuming coding-agent assistance.

Actual effort may be higher depending on SDK issues, integration complexity, provider reliability, and deployment constraints.

---

## 27. Engineering Standards

- Use strict TypeScript.
- Validate external inputs.
- Centralize shared contracts.
- Prefer explicit domain errors.
- Avoid unnecessary abstractions.
- Keep modules cohesive.
- Use database transactions for critical mutations.
- Document architectural decisions.
- Write deterministic tests.
- Pin dependency versions.
- Use reproducible migrations.
- Use reproducible dataset seeding.
- Redact sensitive logs.
- Maintain clear environment configuration.
- Separate offline and live tests.
- Run linting and type checking in CI.
- Do not claim unverified functionality.
- Do not fabricate evaluation results.
- Do not bypass failing tests to reach a phase gate.

A phase is complete only when its acceptance criteria are verified.

---

## 28. Demo and Walkthrough Strategy

Do not demonstrate only a successful order.

Show evidence that the system remains safe under adversarial conditions.

### Demo 1 — Normal ordering

Request:

> Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian.

Demonstrate:

- Structured search.
- Safe dish selection.
- Tool trace.
- Cart preview.
- Explicit confirmation.
- Order placement.
- Live tracking.

### Demo 2 — Unsafe ordering

Use a profile with a shellfish allergy.

Attempt to order prawn curry.

Demonstrate that a direct unsafe MCP call is rejected by backend policy enforcement.

### Demo 3 — Stale confirmation

1. Generate an order preview.
2. Modify cart quantity.
3. Attempt checkout using the old confirmation.

Demonstrate rejection.

### Demo 4 — External MCP client

Use MCP Inspector or another verified client.

Demonstrate:

- Bearer authentication.
- Tool discovery.
- Restaurant search.
- Cart operations.
- Preview.
- Order placement.
- Tracking.

This proves the MCP integration is genuine.

### Demo 5 — Evaluation evidence

Show:

- Official intent coverage.
- Task success.
- Constraint violations.
- Average tool calls.
- Latency.
- Cost.
- One genuine failure.
- Root cause.
- Fix.
- Regression test.

---

## 29. Expected Technical Walkthrough Questions

### Why does the confirmation ID live in code?

Because an LLM prompt cannot enforce transactional integrity.

The backend must verify that a confirmation belongs to the correct user and cart, has not expired, has not been consumed, and still matches the current cart state.

Order creation and confirmation consumption occur atomically.

### How does the agent decide whether to ask or act?

The LLM extracts intent and constraints.

Application-level workflow logic checks whether required information is missing or materially ambiguous.

If the request is sufficiently clear, the agent executes permitted tools.

If ambiguity affects the intended purchase or safety, the agent asks one useful clarifying question.

### How are prompt injections handled?

Restaurant descriptions are untrusted data.

Unnecessary raw descriptions are excluded from security-critical model context.

All mutations pass through authenticated, deterministic commerce policies.

Untrusted text cannot grant permissions, modify approval state, or bypass restrictions.

### Why not use RAG or a vector database?

The catalogue contains only approximately 3,000 structured dishes.

SQL filtering provides deterministic constraint enforcement, simpler debugging, lower infrastructure complexity, and reproducible results.

### What happens if the model ignores a user's allergy?

The backend independently checks the user's persistent allergen restrictions.

Unsafe cart mutations and order placement are rejected regardless of model behavior.

### How are duplicate orders prevented?

Use cart-bound, single-use confirmation records and transactional concurrency control.

Repeated or concurrent checkout requests must not create multiple orders from the same confirmation.

---

## 30. Major Risks and Open Architectural Questions

The final architecture must resolve:

1. Exact MCP tool argument and output schemas.
2. MCP SDK version compatibility.
3. Authentication compatibility across external clients.
4. Human approval guarantees for external MCP clients.
5. High-value reconfirmation protocol.
6. Persistent versus request-specific budget enforcement.
7. Persistent versus request-specific dietary constraints.
8. Single-restaurant versus multi-restaurant carts.
9. Handling of unknown allergens.
10. City-coordinate fallback.
11. Delivery ETA assumptions.
12. Official intent inconsistencies.
13. Dataset redistribution permissions.
14. Model availability and free-tier limits.
15. Provider fallback after uncertain mutations.
16. Database transaction strategy.
17. Simulator persistence.
18. SSE hosting compatibility.
19. Deployment cold starts.
20. Frontend and backend integration contracts.

Do not leave security-critical questions unresolved before implementation.

Document decisions, alternatives, trade-offs, and remaining limitations.

---

## 31. Research References

Use current official documentation when finalizing architecture.

### MCP

Official MCP documentation:

https://modelcontextprotocol.io/

Official TypeScript SDK:

https://github.com/modelcontextprotocol/typescript-sdk

MCP Inspector:

https://modelcontextprotocol.io/docs/tools/inspector

Consult the current specification for:

- Streamable HTTP transport.
- Tool input schemas.
- Tool output schemas.
- Structured content.
- Tool annotations.
- Authorization.
- Protocol compatibility.

### AI SDK

Official documentation:

https://ai-sdk.dev/docs

Tool calling:

https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling

MCP integration:

https://ai-sdk.dev/docs/ai-sdk-core/mcp-tools

### Supabase

Authentication:

https://supabase.com/docs/guides/auth

JWT documentation:

https://supabase.com/docs/guides/auth/jwts

Row-level security:

https://supabase.com/docs/guides/database/postgres/row-level-security

### Prisma

https://www.prisma.io/docs

Review transaction and concurrency-control documentation.

### PostgreSQL

https://www.postgresql.org/docs/

### Gemini

Models:

https://ai.google.dev/gemini-api/docs/models

Pricing:

https://ai.google.dev/gemini-api/docs/pricing

### Groq

Models:

https://console.groq.com/docs/models

### Security

OWASP GenAI Security Project:

https://genai.owasp.org/

Prompt injection guidance:

https://genai.owasp.org/llmrisk/llm01-prompt-injection/

### Testing

Vitest:

https://vitest.dev/

Playwright:

https://playwright.dev/

### Deployment

Vercel documentation:

https://vercel.com/docs

Render documentation:

https://render.com/docs

Replit documentation:

https://docs.replit.com/

Verify current provider limits, pricing, and deployment capabilities.

---

## 32. Final Preliminary Recommendation

Build Twiggy Genie as a policy-enforced commerce platform exposed through authenticated MCP tools.

The central differentiator should be that the application remains correct even when the AI behaves incorrectly.

The recommended solution includes:

- One shared commerce backend.
- PostgreSQL persistence.
- Secure per-user authentication.
- A genuine remote MCP server.
- Typed tool contracts.
- Deterministic dietary and allergen policies.
- Cart-level budget enforcement.
- Transactional single-use confirmations.
- A hybrid conversational agent.
- Streaming tool execution traces.
- Persistent order lifecycle simulation.
- Reproducible evaluation results.
- Strong adversarial testing.
- A responsive conversational frontend.
- Hinglish and preference memory where feasible.

Begin with architecture and contract definition.

Do not begin full implementation until the architecture, dataset findings, security invariants, and phase plans have been independently reviewed and approved.

The official challenge brief and dataset remain authoritative over this preliminary research.
