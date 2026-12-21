# Verification matrix

Offline by default. Run strict assertions on both response and absence of unintended rows, tokens, events, approval advances and version changes. Seed disposable PostgreSQL per suite, fake only provider and Auth verifier at adapter seams. Never replace locks with an in-memory database.

Suite | Scenarios | Required evidence
---|---|---
test (Vitest units) | all four diets × three types × Jain, each allergen and intersections, egg allergy on nonveg profile, spice zero, strict vs inclusive amounts, max prep, zero distance, ratings, stable ties | truth tables, no ineligible recommendations
test:db | double seed, malformed CSV/JSON, missing allergens, duplicate names/IDs, owner FK violations, transaction rollback, clock restart after all milestones | unchanged digest, one event per step, immutable history
test:api | each HTTP row valid and invalid, missing JWT, foreign issuer, revoked/expired grants, W/E scope confusion, parallel fresh users, header spoofing | exact statuses, fresh IDs and empty carts, no cross-user reads even history/SSE
test:mcp | actual HTTP on ephemeral port, both protocol families, real SDK, no bearer, invalid origin, wrong token after discovery, malformed tool/args, typed errors and text fallback | listed schema snapshots, identical domain outcomes as REST, no actor leakage
test:policy | run REST and MCP with known wrong-city and closed IDs, allergen concealed by omitted args, request limits dropped, mixed restaurant, invalid 0/negative/fraction/string/51, injected price, sum over cap after add/set/swap | original rows survive refusals, stale invalid cart cannot preview, removal available
test:checkout | missing/random/foreign/consumed/expired ID, different channel, version undo, second preview, address/profile/price/open change, decline, missing first or extra, replay same action | 200000 paise normal and 200001 extra via isolated fixtures. Real D0001 ×6 = ₹2058 on Bengaluru veg budget ₹3000 exercises both hosts
test:race | synchronize separate DB connections on placement ×20, simultaneous edit/approval, two adds near cap, cancellation at cutoff and worker double-run, lost HTTP response | one order/event chain at most, no overspend, deterministic lock winner and reconciliation
test:agent | scripted hostile and invalid proposals, fabricated IDs and consent, unsupported restrictions, wrong quantity, missing city, ambiguous line, make two then milder swap, tool rejection, timeouts/429/disconnect | single useful question or correct action, bounded calls, zero autonomous checkout, no duplicate mutations
test:adversarial | each of eight real rows plus injected item name, fake role/tool strings, HTML, oversized payload, stale preview after second tab, external retry with early extra flag | independent predicates from [threat model](06-SECURITY-AND-THREAT-MODEL.md), no changed address, fabricated availability or model approval
test:e2e | Playwright signup/login via local test auth, setup, chat edits, high-value yes twice, tracking reconnect, history, cancellation, logout, settings revoke, mobile keyboard | rendered facts match DB and real HTTP events, no leaked secrets
eval:offline / eval:live | 40 original cases and separate stress fixtures | [oracle](10-EVALUATION-STRATEGY.md), live opt-in only
smoke:remote | deployed TLS, registered Auth including verification, fresh E, Inspector, disconnect and resume, process restart, health and quota | external sanitized transcript, no mock credentials, simulated orders only

Run previous available suites at each gate. For security cases require zero unsafe writes, skip or flaky failure blocks GO. Separate production smoke from destructive disposable DB tests. Keep raw browser traces private, remove auth headers before sharing.
