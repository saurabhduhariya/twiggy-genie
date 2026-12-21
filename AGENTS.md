# Instructions for coding sessions

Read [progress](docs/PROGRESS.md) and the active [phase](docs/13-IMPLEMENTATION-PLAN.md) first. Phase 00 needs explicit approval. Work only within authorized scope. No pushes, publication, paid calls, infrastructure or visibility changes without permission.

Authority in descending order for challenge facts: [brief](docs/problem_breif.md), [dataset notes](dataset/twiggy_genie_v1/README.md) and actual ZIP records (preserve observed values), [requirements](docs/00-REQUIREMENTS.md), [decisions](docs/DECISIONS.md), numbered contracts, phase notes. Escalate conflicts and record resolutions. Preliminary research has no normative force.

Use strict TypeScript, exact pins and frozen lockfile. Keep contracts pure, SQL parameterized and migrations reviewed. Derive the actor once per authenticated request. No agent imports from commerce or persistence for tool actions. No direct browser SQL, secret logging, model-generated approvals, hand-written protocol substitutes, eval-specific relaxations, ID rewriting, intent hardcoding or fake traces.

Run the active phase commands plus all earlier offline suites. Once available run pnpm lint, pnpm typecheck, pnpm test, pnpm test:db, pnpm test:api, pnpm test:mcp, pnpm test:agent, pnpm test:e2e and pnpm build. Use disposable DBs. Keep live suites opt-in. Update contracts, regression tests and progress together. Record commands, commit, evidence and unresolved failures. Missing verification means NO-GO for that gate.
