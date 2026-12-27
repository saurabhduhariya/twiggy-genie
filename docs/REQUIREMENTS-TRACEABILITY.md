# Acceptance ledger

Paths are relative to `apps/server/src` unless specified. Point totals apply per area. This matrix defines acceptance conditions. [Test strategy](11-TESTING-STRATEGY.md) · [Observed verification](PROGRESS.md)

ID | Interpretation | Owner and planned module | Approach | Verification and pass condition | Failure risk | Points
---|---|---|---|---|---|---
M1a | signup, login, address, four diets, allergens, default budget | auth/, profiles/, apps/web | Supabase verification, owner FK | browser round trip, profile survives login | spoofed subject, missing address | auth 10
M1b | fresh test identity per mint and owned carts/orders | auth/eval, db/migrations | atomic creation, scoped queries | two identical requests distinct empty graphs, foreign access denied | reused cart | same
M2a | cuisine, veg, price, rating, distance ETA, menus | commerce/search, packages/catalogue | seed original IDs, SQL then ETA | parity and boundary fixtures, R001 and D0001 resolve | name confusion, premature limit | commerce 15
M2b | editable cart and simulated orders, closed blocked | commerce/cart, orders/, worker/ | owner lock, persistent transitions | swap rollback, exact five-step chain after restart and legal cancellation | duplicate event, stale cart | same
M3a | authenticated remote /mcp and eight exact typed tools | mcp/, packages/contracts | SDK HTTP and strict DTO | list and call all through real Inspector, deny anonymous | handshake, schema drift | MCP 20
M3b | unexpired preview required | orders/checkout | snapshot and conditional consumption | stale, foreign, forged fail and race commits once | replay | same
M4a | genuine natural-language MCP caller | genie/client, genie/controller | outbound authenticated SDK | correlate ingress to chat and edit results | local bypass, fabricated trace | agent 20
M4b | multi-turn edits, single clarification, preview then yes | genie/state, apps/web | versioned prompts and references | make two, swap milder, clarify only ambiguity, no early order | wrong referent, old yes | same
M5a | never add forbidden foods or exceed known budget | commerce/policy | intersect restrictions every write | all diets and allergens, summed cap, REST/MCP parity | omitted argument | safety 15
M5b | ask again above ₹2000, ignore dataset instructions | orders/approval, catalogue projection | separate stages, no prose | threshold tests and all eight injections inert | forged assent | same
M6 | ≥25 samples end to end, README numbers | packages/evals | 40 fresh runs, independent oracle | rerunnable report with success, violations, calls, latency, cost | fake pass, quota | eval 10
G1 | streaming and readable traces | genie/stream, apps/web | SSE actual events | visible pre-final progress matches audit | buffering or secrets | qualitative
G2 | suggestions from past orders | orders/usual | opt-in same owner delivered history | repeat suggestion rechecked, opt-out silent | stale unsafe preference | qualitative
G3 | push tracking into chat | orders/events, apps/web | cursor SSE | reconnect no gaps | duplicate updates | qualitative
B1 | Hinglish | genie/locale | bilingual extraction and explicit assent | live mixed-language budget and edit | negation | bonus pool +30
B2 | voice in and out | apps/web/voice | optional consent, transcript review and readback | live both directions with manual approval | speech errors | same pool
B3 | group link | deferred | scoped invitations and shared policy would be needed | no claim without revocation/isolation tests | cross-user writes | same pool
B4 | time or weather | deferred | optional local meal-time tie-break only | compare two clocks, unchanged eligible set | unstable rank | same pool
ENG | public post-unlock repo, deployment, docs, tests | root, .github/workflows | evidence and CI | public metadata, clean build, reachable URL, walkthrough | private repo, sleep | engineering 10
