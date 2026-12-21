# Phase 01 · Isolated users and discoverable catalogue

**Objective** — Isolated users and discoverable catalogue. M1, M2.

**Dependencies and prerequisites** — Phase 00 GO and test Supabase configuration or local verifier fixture.

Use [DATABASE-SCHEMA](../03-DATABASE-SCHEMA.md), [COMMERCE-API](../04-COMMERCE-API.md), [SECURITY-AND-THREAT-MODEL](../06-SECURITY-AND-THREAT-MODEL.md) as specifications.

## Implementation

1. Migrate user, address, profile, base cart and receipt tables. Implement owner-lock helper and transactional account bootstrap.
2. Verify Supabase identity, bind E and external grant lookup to digests and scope. Implement public mint, grant management, revocation, limits and profile/address routes.
3. Implement independent ETA math, diet sets, allergen union, SQL filters, unfiltered menu eligibility and stable sorting. Serve empty owned cart.
4. Exercise actual HTTP with two users, then verify Auth project separately before release. Verify actual responses against the already frozen browser schemas. Coordinate changes via the [ownership procedure](../parallel/FILE-OWNERSHIP-MATRIX.md).

**Expected paths** — apps/server/src/auth, profiles, commerce/search, commerce/policy, packages/contracts/http, db/migrations/002.

**Public interfaces** — resolvePrincipal, withOwner, evaluateDish, search, GET /api/cart and profile, address, restaurant, menu, token routes.

**Database and security** — Add tokens with delegated conversation FK deferred until phase 04. No user ID from input. E cannot mutate settings.

## Exit gate

Mint all four diets with and without budget, two simultaneous identical profiles, bad JWT and revoked token. Check R001 full menu, city mismatch, D0618, spice 0 and price boundaries.

Run from workspace root in addition to earlier offline checks. Live or remote commands require appropriate authorization.

```sh
pnpm db:migrate
pnpm test
pnpm test:db
pnpm test:api
```

GO only after the listed outcomes and checks are evidenced in [progress](../PROGRESS.md). NO-GO for failures or missing evidence. Fix and rerun before dependent work.

**Risks and deferrals** — JWT fixture may conceal issuer drift. Defer actual checkout and delegated tokens.
