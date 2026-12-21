# Decision records

Accepted for planning, pending implementation authorization. [Evidence and pins](12-DEPLOYMENT.md). Each risk is a test or release question.

ID and context | Alternatives | Choice and reason | Consequence and remaining risk
---|---|---|---
01 shared policy | services or monolith | modular monolith for one transaction boundary | reserve capacity for self-call, one outage affects all
02 small catalogue | vector retrieval or SQL | literal normalized SQL and deterministic ranking for 3000 rows | fail safely on paraphrase, test aliases without guessing
03 protocol drift | v1 or split v2, stdio | stable official v2 Streamable HTTP serves two eras | judge version unknown, pin and exercise both
04 identity | full OAuth or manual grant | registered Supabase JWT, scoped opaque MCP grants and fresh local E actor | manual header support required, bearer theft risk
05 constraints | prompt only or durable | profile floor plus cart restriction intersection | conservative resets can add friction, missing external intent unknowable
06 consent | preview UUID alone or recorded stages | server snapshot, UI receipts, host assertions for external | external human presence unverifiable, extra round trip above threshold may surprise judge
07 cart | split merchants or one | single merchant makes ETA, cancellation and total unambiguous | refuse mixed hidden cart, offer explicit new checkout
08 location | random point, reject or centroid | fixed city means for eval, max prep plus simulated road travel | other speed or spice ≥3 may yield different matches. Choose ≥4 for spicy
09 simulator | timers or queue | due rows, transactional event log, restart sweep | polling lag, test catch-up
10 model | autonomous tools or constrained proposals | AI SDK with deterministic action gate, trial Gemini then compare Groq | provider availability and extraction errors require live evidence
11 evaluation | model judge or oracle | independent catalogue and event checks | #5 blocked, retain strict denominator and review subjective lightness
12 deployment | Next.js on Vercel plus API or one process | Vite SPA served by always-on Express for unified origin and streams | no SSR, verify TLS loopback and budget
13 persistence | Prisma or pg | pg exposes locking, partial indexes and composite ownership directly without second schema | hand-map rows and validate migrations and outputs
14 budgets | implied ₹500 or absent | no invented default, profile hard cap, strict under, zero fees | hidden tests may treat under as inclusive, show applied cap
15 availability | hours or boolean | authoritative is_open avoids clock-dependent results | display hours as informational, confirm closure on placement
16 edit and cancellation | silent replacements or explicit changes | no mixed replacement, cancellation only before preparing | cutoff unspecified, document in tool descriptions
17 free-form instructions | infer everything or require grounded input | deterministic parser for known restrictions plus model proposals, clarify uncertainty | language coverage cannot be proven, review extracted facts
