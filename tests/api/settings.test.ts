import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import type { Server } from "node:http";
import { request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../apps/server/src/main.ts";
import { createPool, transaction } from "../../apps/server/src/db/pool.ts";
import { migrate } from "../../apps/server/src/db/migrate.ts";
import { accessTokenVerifier } from "../../apps/server/src/auth/supabase.ts";
import {
  digestToken,
  resolvePrincipal,
  tokenPrefixes,
  withOwner,
} from "../../apps/server/src/auth/principal.ts";
import { assertDisposable, testTargets } from "../../ops/db/targets.ts";
import { createPrivateSchemas } from "../../ops/db/bootstrap.ts";
import { Address, ApiError, IssuedGrant, Profile } from "../../packages/contracts/src/common.ts";
import { cityCentres } from "../../apps/server/src/profiles/geo.ts";
import { evaluateCart, evaluateCartUnderOwnerLock } from "../../apps/server/src/commerce/policy.ts";
import type { CandidateLine } from "../../apps/server/src/commerce/policy.ts";
import { auditDataset, seed } from "../../packages/catalogue/src/index.ts";
import type { Catalogue } from "../../packages/catalogue/src/index.ts";
import { Cart, Menu, Search } from "../../packages/contracts/src/http.ts";
import type { Diet } from "../../packages/contracts/src/common.ts";

const targets = testTargets();
const admin = createPool(targets.admin, "migration");
const migration = createPool(targets.migration, "migration");
const runtime = createPool(targets.runtime);
const issuer = "https://fixture.supabase.co/auth/v1";
const users = new Map<string, unknown>();
let providerCalls = 0;
const verify = accessTokenVerifier(issuer, async (jwt) => {
  providerCalls++;
  const user = users.get(jwt);
  if (user instanceof Error) throw user;
  return user;
});

function credential(
  subject = randomUUID(),
  claims: Record<string, unknown> = {},
  user: Record<string, unknown> = {},
) {
  const payload = {
    sub: subject,
    iss: issuer,
    role: "authenticated",
    aud: "authenticated",
    exp: Math.floor(Date.now() / 1000) + 600,
    ...claims,
  };
  // Only the local Auth-provider seam accepts these fixture credentials.
  const token = `${Buffer.from('{"alg":"fixture"}').toString("base64url")}.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.${randomBytes(32).toString("base64url")}`;
  users.set(token, { id: subject, aud: "authenticated", role: "authenticated", ...user });
  return { subject, token };
}

let server: Server;
let base: string;
let a: ReturnType<typeof credential>;
let b: ReturnType<typeof credential>;
beforeAll(async () => {
  await transaction(admin, async (client) => {
    await assertDisposable(client, targets.tokenHash);
    await client.query(
      "DROP SCHEMA IF EXISTS twiggy CASCADE; DROP SCHEMA IF EXISTS twiggy_meta CASCADE",
    );
    await createPrivateSchemas(client);
  });
  await migrate(migration);
  server = createApp(runtime, { verify }).listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
beforeEach(() => {
  a = credential();
  b = credential();
});
afterAll(async () => {
  if (server)
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  await Promise.all([admin.end(), migration.end(), runtime.end()]);
});

type Options = {
  token?: string;
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
};
async function request(path: string, options: Options = {}, origin = base) {
  const headers = new Headers(options.headers);
  if (options.token) headers.set("Authorization", `Bearer ${options.token}`);
  if (options.body !== undefined) headers.set("Content-Type", "application/json");
  const response = await fetch(origin + path, {
    method: options.method ?? "GET",
    headers,
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  expect(response.headers.get("cache-control")).toBe("no-store");
  const body = response.status === 204 ? await response.text() : await response.json();
  if (response.status >= 400) ApiError.parse(body);
  return { status: response.status, body, headers: response.headers };
}
const home = { label: "Home", city: "Bengaluru", lat: 12.97, lng: 77.59 };
function profile(addressId: string | null = null, version = 0) {
  return { diet: "veg", allergens: ["peanut"], budget: 345.67, addressId, version };
}
function postAddress(token: string, body: unknown = home, key = randomUUID()) {
  return request("/addresses", {
    token,
    method: "POST",
    body,
    headers: { "Idempotency-Key": key },
  });
}
async function owner(subject: string) {
  const { rows } = await migration.query<{ id: string }>(
    "SELECT id FROM twiggy.users WHERE auth_sub=$1",
    [subject],
  );
  const row = rows[0];
  expect(row).toBeDefined();
  return row?.id ?? "";
}
async function cartVersion(subject: string) {
  const id = await owner(subject);
  const { rows } = await migration.query("SELECT version FROM twiggy.carts WHERE user_id=$1", [id]);
  return Number(rows[0]?.version);
}
async function assertNoOwner(subject: string) {
  const result = await migration.query("SELECT id FROM twiggy.users WHERE auth_sub=$1", [subject]);
  expect(result.rowCount).toBe(0);
}

describe("registered authentication and owner bootstrap", () => {
  it("rejects missing and malformed credentials and unverified signatures", async () => {
    const no = await request("/profile");
    expect(no.status).toBe(401);
    expect(no.headers.get("www-authenticate")).toBe("Bearer");
    for (const header of ["Basic abc", "Bearer", "Bearer one,two", "Bearer a.b.c"]) {
      expect((await request("/addresses", { headers: { Authorization: header } })).status).toBe(
        401,
      );
    }
    const forged = `${a.token.slice(0, a.token.lastIndexOf(".") + 1)}different`;
    expect((await request("/addresses", { token: forged })).status).toBe(401);
    await assertNoOwner(a.subject);
  });

  it.each([
    { iss: "https://foreign.supabase.co/auth/v1" },
    { aud: "anon" },
    { role: "service_role" },
    { exp: 1 },
    { nbf: 4102444800 },
    { sub: "invalid" },
    { is_anonymous: true },
  ])("rejects invalid verified-token claims %j before lookup or writes", async (claims) => {
    const invalid = credential(randomUUID(), claims);
    const calls = providerCalls;
    expect((await request("/addresses", { token: invalid.token })).status).toBe(401);
    expect(providerCalls).toBe(calls);
    await assertNoOwner(invalid.subject);
  });

  it("rejects mismatched provider identity, wrong provider role and anonymous provider user", async () => {
    for (const user of [
      { id: randomUUID() },
      { role: "anon" },
      { is_anonymous: true },
      { aud: "foreign" },
    ]) {
      const invalid = credential(randomUUID(), {}, user);
      expect((await request("/addresses", { token: invalid.token })).status).toBe(401);
      await assertNoOwner(invalid.subject);
    }
  });

  it("bootstraps one owner and empty cart atomically for concurrent identical verified requests", async () => {
    const responses = await Promise.all(
      Array.from({ length: 8 }, () => request("/addresses", { token: a.token })),
    );
    for (const response of responses)
      expect(response).toMatchObject({ status: 200, body: { addresses: [] } });
    const id = await owner(a.subject);
    const { rows } = await migration.query(
      "SELECT user_id,restaurant_id,constraints,version FROM twiggy.carts WHERE user_id=$1",
      [id],
    );
    expect(rows).toEqual([{ user_id: id, restaurant_id: null, constraints: {}, version: "0" }]);
    expect(
      (await migration.query("SELECT id FROM twiggy.users WHERE auth_sub=$1", [a.subject]))
        .rowCount,
    ).toBe(1);
    expect((await request("/profile", { token: a.token })).status).toBe(404);
    await migration.query("UPDATE twiggy.users SET disabled_at=clock_timestamp() WHERE id=$1", [
      id,
    ]);
    expect((await request("/addresses", { token: a.token })).status).toBe(401);
  });

  it("denies wrong host, foreign origin, oversized and malformed JSON before identity bootstrap", async () => {
    expect(
      (
        await request("/addresses", {
          token: a.token,
          headers: { Origin: "https://foreign.example" },
        })
      ).status,
    ).toBe(403);
    // Fetch normalizes the Host header; use a real raw HTTP request for spoofing.
    const forgedHost = await new Promise<number | undefined>((resolve, reject) => {
      const call = httpRequest(
        `${base}/addresses`,
        { headers: { Host: "foreign.example", Authorization: `Bearer ${a.token}` } },
        (response) => {
          response.resume();
          resolve(response.statusCode);
        },
      );
      call.on("error", reject).end();
    });
    expect(forgedHost).toBe(403);
    const duplicateAuth = await new Promise<number | undefined>((resolve, reject) => {
      const call = httpRequest(
        `${base}/addresses`,
        {
          headers: [
            "Host",
            new URL(base).host,
            "Authorization",
            `Bearer ${a.token}`,
            "Authorization",
            `Bearer ${b.token}`,
          ],
        },
        (response) => {
          response.resume();
          resolve(response.statusCode);
        },
      );
      call.on("error", reject).end();
    });
    expect(duplicateAuth).toBe(401);
    const raw = await fetch(`${base}/profile`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${a.token}`, "Content-Type": "application/json" },
      body: "{",
    });
    expect(raw.status).toBe(400);
    const large = await request("/profile", {
      token: a.token,
      method: "PUT",
      body: { junk: "x".repeat(17000) },
    });
    expect(large.status).toBe(413);
    await assertNoOwner(a.subject);
  });

  it("limits one credential to 300 requests per minute", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now());
    try {
      for (let i = 0; i < 300; i++)
        expect((await request("/addresses", { token: a.token })).status).toBe(200);
      const calls = providerCalls;
      const next = await request("/addresses", { token: a.token });
      expect(next.status).toBe(429);
      expect(next.headers.get("retry-after")).toBe("60");
      expect(providerCalls).toBe(calls);
    } finally {
      clock.mockRestore();
    }
  }, 15000);
});

describe("public evaluation token mint", () => {
  let evaluationServer: Server;
  let evaluationBase: string;
  const input = { diet: "veg", city: "Bengaluru", allergens: ["peanut", "soy"], budget: 345.67 };
  beforeEach(async () => {
    // No Auth provider is configured on the judging server.
    evaluationServer = createApp(runtime, { enableEval: true }).listen(0, "127.0.0.1");
    await once(evaluationServer, "listening");
    evaluationBase = `http://127.0.0.1:${(evaluationServer.address() as AddressInfo).port}/api`;
  });
  afterEach(async () => {
    await new Promise<void>((resolve, reject) =>
      evaluationServer.close((error) => (error ? reject(error) : resolve())),
    );
  });
  const mint = (body: unknown = input, headers?: Record<string, string>) =>
    request(
      "/eval/token",
      { method: "POST", body, ...(headers ? { headers } : {}) },
      evaluationBase,
    );
  async function tokenFor(body: unknown = input) {
    const response = await mint(body);
    expect(response.status).toBe(200);
    expect(Object.keys(response.body)).toEqual(["token"]);
    expect(response.body.token).toMatch(/^twig_eval_[A-Za-z0-9_-]{43}$/);
    return response.body.token as string;
  }
  async function counts() {
    return (
      await migration.query(`SELECT
      (SELECT count(*) FROM twiggy.users) AS users,
      (SELECT count(*) FROM twiggy.addresses) AS addresses,
      (SELECT count(*) FROM twiggy.profiles) AS profiles,
      (SELECT count(*) FROM twiggy.carts) AS carts,
      (SELECT count(*) FROM twiggy.tokens) AS tokens`)
    ).rows[0];
  }

  it.each([
    ["veg", "Bengaluru", 345.67],
    ["nonveg", "Mumbai", 0],
    ["jain", "Delhi", 1_000_000],
    ["eggetarian", "Hyderabad", undefined],
    ["veg", "Chennai", undefined],
    ["jain", "Pune", undefined],
    ["nonveg", "Pune", undefined],
    ["eggetarian", "Chennai", 0.01],
  ] as const)("persists %s in %s with budget %s", async (diet, city, budget) => {
    const token = await tokenFor({ ...input, diet, city, budget });
    const principal = await resolvePrincipal(runtime, undefined, token, "mcp");
    expect(principal).toMatchObject({ channel: "eval", scopes: ["profile:read", "commerce"] });
    const saved = Profile.parse((await request("/profile", { token }, evaluationBase)).body);
    expect(saved).toMatchObject({
      diet,
      allergens: input.allergens,
      budget: budget ?? null,
      version: 0,
    });
    const [lat, lng] = cityCentres[city];
    const { body } = await request("/addresses", { token }, evaluationBase);
    expect(body.addresses).toHaveLength(1);
    expect(Address.parse(body.addresses[0])).toMatchObject({
      id: saved.addressId,
      city,
      lat,
      lng,
      simulated: true,
      version: 0,
    });
    const { rows } = await migration.query(
      `SELECT u.kind AS owner_kind,u.auth_sub,u.expires_at AS owner_expiry,
        t.digest,t.kind,t.issued_at,t.expires_at,t.revoked_at,t.conversation_id,
        c.restaurant_id,c.constraints,c.version,p.budget_paise,p.allergens
       FROM twiggy.users u JOIN twiggy.tokens t ON t.user_id=u.id
       JOIN twiggy.carts c ON c.user_id=u.id JOIN twiggy.profiles p ON p.user_id=u.id
       WHERE u.id=$1`,
      [principal.userId],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      owner_kind: "eval",
      auth_sub: null,
      kind: "eval",
      digest: digestToken(token),
      revoked_at: null,
      conversation_id: null,
      restaurant_id: null,
      constraints: {},
      version: "0",
      budget_paise: budget === undefined ? null : Math.round(budget * 100),
      allergens: input.allergens,
    });
    expect(rows[0].expires_at).toEqual(rows[0].owner_expiry);
    expect(rows[0].expires_at.getTime() - rows[0].issued_at.getTime()).toBe(86_400_000);
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it("creates distinct owner graphs for repeats and 40 simultaneous requests behind one IP", async () => {
    const first = await tokenFor();
    const second = await tokenFor();
    const tokens = [
      first,
      second,
      ...(await Promise.all(Array.from({ length: 40 }, () => tokenFor()))),
    ];
    expect(new Set(tokens).size).toBe(42);
    const principals = await Promise.all(
      tokens.map((token) => resolvePrincipal(runtime, undefined, token, "mcp")),
    );
    expect(new Set(principals.map((principal) => principal.userId)).size).toBe(42);
    const { rows } = await migration.query(
      `SELECT count(*)::int AS owners,count(DISTINCT p.address_id)::int AS addresses,
        count(DISTINCT c.id)::int AS carts,count(DISTINCT t.id)::int AS tokens
       FROM twiggy.users u JOIN twiggy.profiles p ON p.user_id=u.id
       JOIN twiggy.addresses a ON a.user_id=u.id AND a.id=p.address_id
       JOIN twiggy.carts c ON c.user_id=u.id
       JOIN twiggy.tokens t ON t.user_id=u.id WHERE u.id=ANY($1::uuid[])`,
      [principals.map((principal) => principal.userId)],
    );
    expect(rows[0]).toEqual({ owners: 42, addresses: 42, carts: 42, tokens: 42 });
  }, 15000);

  it("rejects invalid and privileged inputs without persisting anything", async () => {
    const before = await counts();
    for (const body of [
      {},
      [],
      null,
      { ...input, city: "London" },
      { ...input, diet: "egg" },
      { ...input, allergens: ["unknown"] },
      { ...input, allergens: ["soy", "soy"] },
      { ...input, allergens: null },
      { ...input, allergens: undefined },
      ...[-1, 0.001, 1_000_001, "500", null].map((budget) => ({ ...input, budget })),
      { ...input, userId: randomUUID() },
      { ...input, runner: true },
      { ...input, scopes: ["chat"] },
      { ...input, kind: "registered" },
      { ...input, lat: 12.9 },
    ])
      expect((await mint(body)).status).toBe(400);
    const raw = await fetch(`${evaluationBase}/eval/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{",
    });
    expect(raw.status).toBe(400);
    expect((await mint({ ...input, junk: "x".repeat(17000) })).status).toBe(413);
    expect(
      (await request("/eval/token?extra=1", { method: "POST", body: input }, evaluationBase))
        .status,
    ).toBe(400);
    expect((await request("/eval/token", { method: "POST" }, evaluationBase)).status).toBe(415);
    expect((await mint(input, { Origin: "https://foreign.example" })).status).toBe(403);
    expect(await counts()).toEqual(before);
  });

  it("keeps the mint disabled by default", async () => {
    const before = await counts();
    expect((await request("/eval/token", { method: "POST", body: input })).status).toBe(404);
    expect(await counts()).toEqual(before);
  });

  it("isolates registered and evaluation settings and denies privileged operations", async () => {
    const registeredAddress = Address.parse((await postAddress(a.token)).body);
    const registered = await request("/profile", {
      token: a.token,
      method: "PUT",
      body: profile(registeredAddress.id),
    });
    expect(registered.status).toBe(200);
    const token = await tokenFor();
    const other = await tokenFor({ ...input, city: "Pune", diet: "jain" });
    const mine = Profile.parse((await request("/profile", { token })).body);
    const theirs = Profile.parse((await request("/profile", { token: other })).body);
    expect(mine.addressId).not.toBe(theirs.addressId);
    expect(mine.addressId).not.toBe(registeredAddress.id);
    expect(
      (await request("/addresses", { token })).body.addresses.map(
        (address: { id: string }) => address.id,
      ),
    ).toEqual([mine.addressId]);
    expect((await request("/profile", { token: a.token })).body).toEqual(registered.body);
    for (const addressId of [mine.addressId, theirs.addressId, registeredAddress.id]) {
      expect(
        (
          await request("/profile", {
            token,
            method: "PUT",
            body: { ...mine, addressId, budget: null },
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await request(`/addresses/${addressId}`, {
            token,
            method: "PUT",
            body: { ...home, version: 0 },
          })
        ).status,
      ).toBe(403);
      expect(
        (await request(`/addresses/${addressId}?version=0`, { token, method: "DELETE" })).status,
      ).toBe(403);
    }
    expect((await postAddress(token)).status).toBe(403);
    expect((await request("/tokens", { token })).status).toBe(403);
    expect((await request("/tokens", { token, method: "POST", body: {} })).status).toBe(403);
    const principal = await resolvePrincipal(runtime, undefined, token, "mcp");
    expect(
      (await request(`/tokens/${principal.credentialId}`, { token, method: "DELETE" })).status,
    ).toBe(403);
    expect(
      (await request(`/tokens/${principal.credentialId}`, { token: a.token, method: "DELETE" }))
        .status,
    ).toBe(404);
    expect((await request("/profile", { token })).body).toEqual(mine);
    expect((await request("/profile", { token: other })).body).toEqual(theirs);
    expect((await request("/profile", { token: a.token })).body).toEqual(registered.body);
  });

  it.each(["token expiry", "owner expiry", "revocation"])(
    "rejects %s for minted tokens",
    async (reason) => {
      const token = await tokenFor();
      const principal = await resolvePrincipal(runtime, undefined, token, "mcp");
      if (reason === "token expiry") {
        await migration.query(
          "UPDATE twiggy.tokens SET issued_at=clock_timestamp()-interval '25 hours',expires_at=clock_timestamp()-interval '1 hour' WHERE id=$1",
          [principal.credentialId],
        );
      } else if (reason === "owner expiry") {
        await migration.query(
          "UPDATE twiggy.users SET expires_at=clock_timestamp()-interval '1 hour' WHERE id=$1",
          [principal.userId],
        );
      } else {
        await migration.query("UPDATE twiggy.tokens SET revoked_at=clock_timestamp() WHERE id=$1", [
          principal.credentialId,
        ]);
      }
      expect((await request("/profile", { token })).status).toBe(401);
      await expect(resolvePrincipal(runtime, undefined, token, "mcp")).rejects.toMatchObject({
        status: 401,
      });
      await expect(
        withOwner(runtime, principal, async () => {
          throw new Error("Inactive owner executed");
        }),
      ).rejects.toMatchObject({ status: 401 });
    },
  );

  it.each(["profiles", "tokens"] as const)(
    "rolls back all writes on a real %s insert failure",
    async (table) => {
      const before = await counts();
      await migration.query(`CREATE FUNCTION twiggy.fail_eval_insert() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'Injected insert failure'; END; $$;
      CREATE TRIGGER fail_eval_insert BEFORE INSERT ON twiggy.${table}
      FOR EACH ROW EXECUTE FUNCTION twiggy.fail_eval_insert()`);
      try {
        expect((await mint()).status).toBe(503);
        expect(await counts()).toEqual(before);
      } finally {
        await migration.query(
          `DROP TRIGGER fail_eval_insert ON twiggy.${table}; DROP FUNCTION twiggy.fail_eval_insert()`,
        );
      }
      await tokenFor();
    },
  );

  it("enforces a 60-request burst and 120/minute refill per IP, ignoring untrusted forwarding headers", async () => {
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    try {
      for (let i = 0; i < 60; i++) expect((await mint({})).status).toBe(400);
      const denied = await mint(input, { "X-Forwarded-For": "203.0.113.50" });
      expect(denied.status).toBe(429);
      expect(denied.headers.get("retry-after")).toBe("60");
      clock.mockReturnValue(now + 499);
      expect((await mint()).status).toBe(429);
      clock.mockReturnValue(now + 500);
      await tokenFor();
      expect((await mint()).status).toBe(429);
      clock.mockReturnValue(now + 30_500);
      for (let i = 0; i < 60; i++) expect((await mint({})).status).toBe(400);
      expect((await mint()).status).toBe(429);
    } finally {
      clock.mockRestore();
    }
  }, 15000);
});

describe("profile and address ownership", () => {
  it("creates and edits all four diets and exact rupee budget, returning frozen types", async () => {
    const address = Address.parse((await postAddress(a.token)).body);
    let saved = await request("/profile", {
      token: a.token,
      method: "PUT",
      body: profile(address.id),
    });
    expect(saved.status).toBe(200);
    expect(Profile.parse(saved.body)).toEqual({ ...profile(address.id), version: 1 });
    for (const diet of ["jain", "eggetarian", "nonveg", "veg"]) {
      const prior = Profile.parse(saved.body);
      saved = await request("/profile", {
        token: a.token,
        method: "PUT",
        body: { ...prior, diet, budget: null },
      });
      expect(saved.status).toBe(200);
      expect(Profile.parse(saved.body)).toMatchObject({
        diet,
        budget: null,
        version: prior.version + 1,
      });
    }
    const current = await request("/profile", { token: a.token });
    expect(current.body).toEqual(saved.body);
    expect(await cartVersion(a.subject)).toBe(5);
    expect(
      (await request("/profile", { token: a.token, method: "PUT", body: profile(address.id) }))
        .status,
    ).toBe(409);
  });

  it("rejects invalid profile shapes, budgets, allergens and ownership without changing current state", async () => {
    const homeA = Address.parse((await postAddress(a.token)).body);
    const homeB = Address.parse((await postAddress(b.token)).body);
    const created = await request("/profile", {
      token: a.token,
      method: "PUT",
      body: profile(homeA.id),
    });
    const valid = Profile.parse(created.body);
    for (const change of [
      { diet: "unknown" },
      { allergens: ["egg", "egg"] },
      { allergens: ["fish"] },
      { budget: "500" },
      { budget: 1.005 },
      { budget: 1000000.01 },
      { budget: -1 },
      { version: 9007199254740992 },
      { userId: await owner(b.subject) },
    ]) {
      expect(
        (
          await request("/profile", {
            token: a.token,
            method: "PUT",
            body: { ...valid, ...change },
          })
        ).status,
      ).toBe(400);
    }
    expect(
      (
        await request("/profile", {
          token: a.token,
          method: "PUT",
          body: { ...valid, addressId: homeB.id },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await request("/profile", {
          token: b.token,
          headers: { "X-User-Id": await owner(a.subject) },
        })
      ).status,
    ).toBe(404);
    expect((await request("/profile", { token: a.token })).body).toEqual(valid);
    expect(await cartVersion(a.subject)).toBe(1);
  });

  it("handles concurrent versioned profile edits with exactly one successful change", async () => {
    const initial = Profile.parse(
      (await request("/profile", { token: a.token, method: "PUT", body: profile() })).body,
    );
    const results = await Promise.all(
      [100, 200].map((budget) =>
        request("/profile", { token: a.token, method: "PUT", body: { ...initial, budget } }),
      ),
    );
    expect(results.map((x) => x.status).sort()).toEqual([200, 409]);
    expect((await request("/profile", { token: a.token })).body).toEqual(
      results.find((x) => x.status === 200)?.body,
    );
    expect(await cartVersion(a.subject)).toBe(2);
  });

  it("deduplicates concurrent address creation by canonical owner/key and stores redacted receipts", async () => {
    const key = randomUUID();
    const results = await Promise.all([
      postAddress(a.token, home, key),
      postAddress(a.token, home, key),
    ]);
    expect(results[0]?.status).toBe(200);
    expect(results[1]?.body).toEqual(results[0]?.body);
    const address = Address.parse(results[0]?.body);
    expect((await request("/addresses", { token: a.token })).body).toEqual({
      addresses: [address],
    });
    expect((await postAddress(a.token, { ...home, label: "Office" }, key)).status).toBe(409);
    const secondOwner = Address.parse((await postAddress(b.token, home, key)).body);
    expect(secondOwner.id).not.toBe(address.id);
    const { rows } = await migration.query(
      "SELECT result,octet_length(request_hash) AS length FROM twiggy.receipts WHERE user_id=$1 AND key=$2",
      [await owner(a.subject), key],
    );
    expect(rows).toEqual([{ result: { id: address.id, version: 1 }, length: 32 }]);
    const edited = await request(`/addresses/${address.id}`, {
      token: a.token,
      method: "PUT",
      body: { ...home, label: "Updated", version: 1 },
    });
    expect(edited.status).toBe(200);
    expect((await postAddress(a.token, home, key)).body).toEqual(address);
    expect((await request("/addresses", { token: a.token })).body).toEqual({
      addresses: [edited.body],
    });
  });

  it("rejects invalid coordinates, location, extra identity fields and missing keys", async () => {
    for (const body of [
      { ...home, lat: 91 },
      { ...home, lng: "77.59" },
      { ...home, simulated: true },
      { ...home, userId: randomUUID() },
      { label: "Home", city: "Bengaluru", lat: 12.97 },
    ]) {
      expect((await postAddress(a.token, body)).status).toBe(400);
    }
    expect((await postAddress(a.token, { ...home, lat: 19.07, lng: 72.87 })).status).toBe(422);
    expect(
      (await request("/addresses", { token: a.token, method: "POST", body: home })).status,
    ).toBe(400);
    expect((await request("/addresses", { token: a.token })).body).toEqual({ addresses: [] });
    const [lat, lng] = cityCentres.Bengaluru;
    const degrees = 180 / (Math.PI * 6371);
    expect((await postAddress(a.token, { ...home, lat: lat + 49.99 * degrees, lng })).status).toBe(
      200,
    );
    expect((await postAddress(a.token, { ...home, lat: lat + 50.01 * degrees, lng })).status).toBe(
      422,
    );
  });

  it("isolates address edits, version conflicts, active selection and archival", async () => {
    const active = Address.parse((await postAddress(a.token)).body);
    const inactive = Address.parse((await postAddress(a.token, { ...home, label: "Office" })).body);
    const other = Address.parse((await postAddress(b.token)).body);
    await request("/profile", { token: a.token, method: "PUT", body: profile(active.id) });
    expect((await request("/addresses", { token: b.token })).body).toEqual({ addresses: [other] });
    expect(
      (
        await request(`/addresses/${active.id}`, {
          token: b.token,
          method: "PUT",
          body: { ...home, version: 1 },
        })
      ).status,
    ).toBe(404);
    expect(
      (await request(`/addresses/${active.id}?version=1`, { token: b.token, method: "DELETE" }))
        .status,
    ).toBe(404);
    expect(
      (await request(`/addresses/${active.id}?version=1`, { token: a.token, method: "DELETE" }))
        .status,
    ).toBe(409);
    expect(
      (
        await request(`/addresses/${active.id}`, {
          token: a.token,
          method: "PUT",
          body: { ...home, version: 0 },
        })
      ).status,
    ).toBe(409);
    const updated = await request(`/addresses/${active.id}`, {
      token: a.token,
      method: "PUT",
      body: { ...home, label: "New Home", version: 1 },
    });
    expect(Address.parse(updated.body)).toMatchObject({ label: "New Home", version: 2 });
    expect(await cartVersion(a.subject)).toBe(2);
    const editInactive = await request(`/addresses/${inactive.id}`, {
      token: a.token,
      method: "PUT",
      body: { ...home, version: 1 },
    });
    expect(editInactive.status).toBe(200);
    expect(await cartVersion(a.subject)).toBe(2);
    expect(
      (await request(`/addresses/${inactive.id}?version=1`, { token: a.token, method: "DELETE" }))
        .status,
    ).toBe(409);
    expect(
      (
        await request(`/addresses/${inactive.id}?version=2&extra=1`, {
          token: a.token,
          method: "DELETE",
        })
      ).status,
    ).toBe(400);
    expect(
      (await request(`/addresses/${inactive.id}?version=2`, { token: a.token, method: "DELETE" }))
        .status,
    ).toBe(204);
    expect(
      (await request(`/addresses/${inactive.id}?version=2`, { token: a.token, method: "DELETE" }))
        .status,
    ).toBe(404);
    expect((await request("/addresses", { token: a.token })).body).toEqual({
      addresses: [updated.body],
    });
  });

  it("database constraints reject cross-owner profile addresses and runtime catalogue/ledger mutations", async () => {
    const address = Address.parse((await postAddress(b.token)).body);
    await request("/addresses", { token: a.token });
    const id = await owner(a.subject);
    await expect(
      migration.query(
        "INSERT INTO twiggy.profiles(user_id,diet,allergens,address_id) VALUES ($1,'veg','{}',$2)",
        [id, address.id],
      ),
    ).rejects.toMatchObject({ code: "23503" });
    await expect(
      migration.query(
        "INSERT INTO twiggy.addresses(user_id,label,city,lat,lng,simulated) VALUES ($1,'Invalid','Pune',18.5,73.8,true)",
        [id],
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(runtime.query("DELETE FROM twiggy_meta.migrations")).rejects.toMatchObject({
      code: "42501",
    });
    await expect(runtime.query("UPDATE twiggy.dishes SET price_paise=1")).rejects.toMatchObject({
      code: "42501",
    });
  });
});

describe("external grants and credential scope", () => {
  it("issues fresh 32-byte tokens once, persists only digest, lists metadata and enforces revocation", async () => {
    const first = IssuedGrant.parse(
      (await request("/tokens", { token: a.token, method: "POST", body: {} })).body,
    );
    const second = IssuedGrant.parse(
      (await request("/tokens", { token: a.token, method: "POST", body: {} })).body,
    );
    expect(first.token).not.toBe(second.token);
    expect(Buffer.from(first.token.slice(tokenPrefixes.external.length), "base64url")).toHaveLength(
      32,
    );
    expect(first.token.startsWith(tokenPrefixes.external)).toBe(true);
    const { rows } = await migration.query(
      "SELECT digest,expires_at,issued_at FROM twiggy.tokens WHERE id=$1",
      [first.id],
    );
    expect(rows[0]?.digest).toEqual(digestToken(first.token));
    expect(rows[0]?.expires_at.getTime() - rows[0]?.issued_at.getTime()).toBe(
      7 * 24 * 60 * 60 * 1000,
    );
    expect((await request("/tokens", { token: a.token })).body).toEqual({
      tokens: [
        { id: first.id, expiresAt: first.expiresAt },
        { id: second.id, expiresAt: second.expiresAt },
      ],
    });
    expect((await request("/tokens", { token: b.token })).body).toEqual({ tokens: [] });
    expect((await request("/profile", { token: first.token })).status).toBe(403);
    expect(
      (await request("/tokens", { token: first.token, method: "POST", body: {} })).status,
    ).toBe(403);
    const principal = await resolvePrincipal(runtime, verify, first.token, "mcp");
    expect(principal).toMatchObject({
      userId: await owner(a.subject),
      channel: "external",
      credentialId: first.id,
      scopes: ["commerce"],
    });
    await expect(resolvePrincipal(runtime, verify, a.token, "mcp")).rejects.toMatchObject({
      status: 403,
    });
    expect(
      (await request(`/tokens/${first.id}`, { token: b.token, method: "DELETE" })).status,
    ).toBe(404);
    expect(
      (await request(`/tokens/${first.id}`, { token: a.token, method: "DELETE" })).status,
    ).toBe(204);
    expect(
      (await request(`/tokens/${first.id}`, { token: a.token, method: "DELETE" })).status,
    ).toBe(204);
    await expect(resolvePrincipal(runtime, verify, first.token, "mcp")).rejects.toMatchObject({
      status: 401,
    });
    await expect(
      withOwner(runtime, principal, async () => {
        throw new Error("revoked grant executed");
      }),
    ).rejects.toMatchObject({ status: 401 });
    expect((await request("/tokens", { token: a.token })).body).toEqual({
      tokens: [{ id: second.id, expiresAt: second.expiresAt }],
    });
    await migration.query(
      "UPDATE twiggy.tokens SET issued_at=clock_timestamp()-interval '2 days',expires_at=clock_timestamp()-interval '1 day' WHERE id=$1",
      [second.id],
    );
    await expect(resolvePrincipal(runtime, verify, second.token, "mcp")).rejects.toMatchObject({
      status: 401,
    });
    expect((await request("/tokens", { token: a.token })).body).toEqual({ tokens: [] });
  });

  it("rejects expired owners and verifies revocation under the owner lock", async () => {
    const grant = IssuedGrant.parse(
      (await request("/tokens", { token: a.token, method: "POST", body: {} })).body,
    );
    const p = await resolvePrincipal(runtime, verify, grant.token, "mcp");
    const lock = await migration.connect();
    try {
      await lock.query("BEGIN");
      await lock.query("SELECT id FROM twiggy.users WHERE id=$1 FOR UPDATE", [p.userId]);
      const action = withOwner(runtime, p, async () => {
        throw new Error("operation ran after revocation");
      });
      const denied = expect(action).rejects.toMatchObject({ status: 401 });
      await lock.query("UPDATE twiggy.tokens SET revoked_at=clock_timestamp() WHERE id=$1", [
        grant.id,
      ]);
      await lock.query("COMMIT");
      await denied;
    } finally {
      await lock.query("ROLLBACK");
      lock.release();
    }
    const other = IssuedGrant.parse(
      (await request("/tokens", { token: b.token, method: "POST", body: {} })).body,
    );
    await migration.query("UPDATE twiggy.users SET disabled_at=clock_timestamp() WHERE id=$1", [
      await owner(b.subject),
    ]);
    await expect(resolvePrincipal(runtime, verify, other.token, "mcp")).rejects.toMatchObject({
      status: 401,
    });
  });

  it("allows existing evaluation credentials only scoped reads with mint disabled", async () => {
    const id = randomUUID();
    const addressId = randomUUID();
    const token = tokenPrefixes.eval + randomBytes(32).toString("base64url");
    // This isolated SQL fixture verifies the C04 resolver for pre-existing grants.
    await transaction(migration, async (client) => {
      await client.query(
        "INSERT INTO twiggy.users(id,kind,expires_at) VALUES($1,'eval',clock_timestamp()+interval '1 day')",
        [id],
      );
      await client.query(
        "INSERT INTO twiggy.addresses(id,user_id,label,city,lat,lng,simulated,version) VALUES($1,$2,'Centre','Pune',18.5,73.8,true,1)",
        [addressId, id],
      );
      await client.query(
        "INSERT INTO twiggy.profiles(user_id,diet,allergens,address_id,version) VALUES($1,'veg','{}',$2,1)",
        [id, addressId],
      );
      await client.query("INSERT INTO twiggy.carts(user_id) VALUES($1)", [id]);
      await client.query(
        "INSERT INTO twiggy.tokens(user_id,digest,kind,expires_at) VALUES($1,$2,'eval',clock_timestamp()+interval '1 day')",
        [id, digestToken(token)],
      );
    });
    expect((await request("/profile", { token })).body).toMatchObject({
      addressId,
      diet: "veg",
      budget: null,
    });
    expect((await request("/addresses", { token })).body).toMatchObject({
      addresses: [{ id: addressId, simulated: true }],
    });
    expect(
      (await request("/profile", { token, method: "PUT", body: profile(addressId, 1) })).status,
    ).toBe(403);
    expect((await postAddress(token)).status).toBe(403);
    expect(
      (
        await request(`/addresses/${addressId}`, {
          token,
          method: "PUT",
          body: { ...home, version: 1 },
        })
      ).status,
    ).toBe(403);
    expect(
      (await request(`/addresses/${addressId}?version=1`, { token, method: "DELETE" })).status,
    ).toBe(403);
    expect((await request("/tokens", { token })).status).toBe(403);
    expect((await request("/tokens", { token, method: "POST", body: {} })).status).toBe(403);
    expect((await request(`/tokens/${randomUUID()}`, { token, method: "DELETE" })).status).toBe(
      403,
    );
    expect(
      (await request("/eval/token", { token: a.token, method: "POST", body: {} })).status,
    ).toBe(404);
    expect(await resolvePrincipal(runtime, verify, token, "mcp")).toMatchObject({
      userId: id,
      channel: "eval",
    });
    await migration.query(
      "UPDATE twiggy.users SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
      [id],
    );
    expect((await request("/profile", { token })).status).toBe(401);
  });
});

describe("commerce discovery with the audited PostgreSQL catalogue", () => {
  let discoveryServer: Server;
  let discoveryBase: string;
  let source: Catalogue;

  beforeAll(async () => {
    source = auditDataset().catalogue;
    const client = await migration.connect();
    try {
      await seed(client);
    } finally {
      client.release();
    }
    discoveryServer = createApp(runtime, { verify, enableEval: true }).listen(0, "127.0.0.1");
    await once(discoveryServer, "listening");
    discoveryBase = `http://127.0.0.1:${(discoveryServer.address() as AddressInfo).port}/api`;
  });
  afterAll(async () => {
    if (discoveryServer)
      await new Promise<void>((resolve, reject) =>
        discoveryServer.close((error) => (error ? reject(error) : resolve())),
      );
  });
  async function mint(overrides: Record<string, unknown> = {}) {
    const response = await request(
      "/eval/token",
      {
        method: "POST",
        body: { diet: "nonveg", allergens: [], city: "Bengaluru", ...overrides },
      },
      discoveryBase,
    );
    expect(response.status).toBe(200);
    return response.body.token as string;
  }
  async function get(path: string, token: string) {
    return request(path, { token }, discoveryBase);
  }
  async function menu(token: string, id: string, query = "") {
    const response = await get(`/restaurants/${id}/menu${query}`, token);
    expect(response.status).toBe(200);
    return Menu.parse(response.body);
  }
  async function discover(token: string, query = "") {
    const response = await get(`/restaurants${query}`, token);
    expect(response.status).toBe(200);
    return Search.parse(response.body);
  }
  // Independent reference computation from the audited source, without the server's
  // distance, eligibility or ranking functions.
  function referenceEta(restaurant: Catalogue["restaurants"][number], prep: number) {
    const rad = Math.PI / 180;
    const lat = 12.9680135;
    const lng = 77.587095;
    const a =
      Math.sin(((restaurant.lat - lat) * rad) / 2) ** 2 +
      Math.cos(lat * rad) *
        Math.cos(restaurant.lat * rad) *
        Math.sin(((restaurant.lng - lng) * rad) / 2) ** 2;
    return prep + Math.ceil(38226 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, a)))));
  }

  it("returns the exact R001 menu with all 25 original records and stable source IDs", async () => {
    const token = await mint();
    const actual = await menu(token, "R001");
    expect(actual.restaurant).toEqual({
      id: "R001",
      name: "Chaat Hub 1",
      city: "Bengaluru",
      cuisine: "South Indian",
      rating: 4.7,
      isOpen: true,
      priceBand: 2,
      openHours: "10:00-23:00",
    });
    expect(actual.dishes).toHaveLength(25);
    const expected = source.dishes.filter((dish) => dish.restaurant_id === "R001");
    for (const dish of expected) {
      expect(actual.dishes.find((item) => item.id === dish.id)).toEqual({
        id: dish.id,
        restaurantId: dish.restaurant_id,
        name: dish.name,
        vegType: dish.veg_type,
        jainFriendly: dish.jain_friendly,
        spiceLevel: dish.spice_level,
        allergens: dish.allergens,
        pricePaise: dish.price_paise,
        prepMinutes: dish.prep_minutes,
        rating: dish.rating,
        etaMinutes: dish.prep_minutes + 27,
        eligible: true,
        reasons: [],
      });
    }
    const ids = actual.dishes.map((dish) => dish.id);
    expect(ids.indexOf("D0005")).toBeLessThan(ids.indexOf("D0008"));
    expect(await menu(token, "R001")).toEqual(actual);
  });

  it("matches D0618 using exact inclusive price, spice, rating, quantity, budget and ETA bounds", async () => {
    const token = await mint({ diet: "veg", allergens: ["peanut"] });
    const filters =
      "?city=Bengaluru&restaurantName=dosa%20co%2025&cuisine=North%20Indian&dishName=Kadai%20Paneer%20(Regular)&minPrice=272&maxPrice=272.00&minSpice=4&maxSpice=4&minRating=3.6&minDishRating=3.2&quantity=2&maxTotal=544&maxEtaMinutes=27";
    const actual = await discover(token, filters);
    expect(actual.restaurants).toHaveLength(1);
    expect(actual.restaurants[0]?.matches).toEqual([
      {
        id: "D0618",
        restaurantId: "R025",
        name: "Kadai Paneer (Regular)",
        vegType: "veg",
        jainFriendly: false,
        spiceLevel: 4,
        allergens: ["dairy"],
        pricePaise: 27200,
        prepMinutes: 15,
        rating: 3.2,
        etaMinutes: 27,
        eligible: true,
        reasons: [],
      },
    ]);
    expect(actual.restaurants[0]?.etaMinutes).toBe(27);
    for (const [from, to] of [
      ["minPrice=272", "minPrice=272.01"],
      ["maxPrice=272.00", "maxPrice=271.99"],
      ["minSpice=4&maxSpice=4", "minSpice=0&maxSpice=3"],
      ["minRating=3.6", "minRating=3.61"],
      ["minDishRating=3.2", "minDishRating=3.21"],
      ["quantity=2", "quantity=3"],
      ["maxTotal=544", "maxTotal=543.99"],
      ["maxEtaMinutes=27", "maxEtaMinutes=26"],
    ] as const) {
      // Price splits must remain valid ranges to exercise actual exclusion.
      let query = filters.replace(from, to);
      if (from === "minPrice=272") query = query.replace("maxPrice=272.00", "maxPrice=300");
      if (from === "maxPrice=272.00") query = query.replace("minPrice=272", "minPrice=0");
      expect((await discover(token, query)).restaurants).toEqual([]);
    }
    const quantity50 = await discover(
      token,
      filters.replace("quantity=2", "quantity=50").replace("maxTotal=544", "maxTotal=13600"),
    );
    expect(quantity50.restaurants[0]?.matches[0]?.id).toBe("D0618");
    expect(
      (
        await discover(
          token,
          filters.replace("quantity=2", "quantity=50").replace("maxTotal=544", "maxTotal=13599.99"),
        )
      ).restaurants,
    ).toEqual([]);
  });

  it.each(["veg", "jain", "eggetarian", "nonveg"] as const)(
    "enforces %s across unfiltered and filtered menus and never loosens profile diet",
    async (diet: Diet) => {
      const token = await mint({ diet });
      const allowed = (dish: Catalogue["dishes"][number]) => {
        if (diet === "jain") return dish.veg_type === "veg" && dish.jain_friendly;
        if (diet === "veg") return dish.veg_type === "veg";
        if (diet === "eggetarian") return dish.veg_type !== "nonveg";
        return true;
      };
      for (const id of ["R001", "R007"]) {
        const full = await menu(token, id);
        expect(full.dishes).toHaveLength(25);
        const rows = source.dishes.filter((dish) => dish.restaurant_id === id);
        for (const dish of rows) {
          const item = full.dishes.find((item) => item.id === dish.id);
          expect(item?.eligible).toBe(allowed(dish));
          expect(item?.reasons).toEqual(allowed(dish) ? [] : ["DIET_VIOLATION"]);
        }
        const filtered = await menu(token, id, "?diet=nonveg&veg=false");
        expect(filtered.dishes.map((dish) => dish.id).sort()).toEqual(
          rows
            .filter(allowed)
            .map((dish) => dish.id)
            .sort(),
        );
        const vegetarian = await menu(token, id, "?veg=true");
        expect(vegetarian.dishes.map((dish) => dish.id).sort()).toEqual(
          rows
            .filter((dish) => allowed(dish) && dish.veg_type === "veg")
            .map((dish) => dish.id)
            .sort(),
        );
      }
      const found = await discover(token, "?diet=nonveg&veg=false");
      expect(found.restaurants.length).toBeGreaterThan(0);
      for (const item of found.restaurants.flatMap((group) => group.matches)) {
        const original = source.dishes.find((dish) => dish.id === item.id);
        expect(original && allowed(original)).toBe(true);
        expect(item.eligible).toBe(true);
      }
    },
  );

  it("intersects request diet and unions repeated profile/request allergens with all blocked reasons", async () => {
    const token = await mint({ diet: "veg", allergens: ["peanut"], budget: 250 });
    const full = await menu(token, "R001");
    expect(full.dishes.find((dish) => dish.id === "D0002")?.reasons).toEqual([
      "DIET_VIOLATION",
      "BUDGET_EXCEEDED",
    ]);
    expect(full.dishes.find((dish) => dish.id === "D0010")?.reasons).toEqual(["ALLERGEN_CONFLICT"]);
    expect(full.dishes.find((dish) => dish.id === "D0015")?.reasons).toEqual([
      "ALLERGEN_CONFLICT",
      "BUDGET_EXCEEDED",
    ]);
    const filtered = await menu(
      token,
      "R001",
      "?diet=jain&allergens=peanut&allergens=tree_nut&maxTotal=1000000",
    );
    expect(filtered.dishes).toEqual([]);
    const requestOnly = await mint({ diet: "nonveg", allergens: ["peanut"] });
    const result = await menu(requestOnly, "R001", "?diet=jain&allergens=gluten&allergens=peanut");
    expect(result.dishes.length).toBeGreaterThan(0);
    expect(
      result.dishes.every(
        (dish) =>
          dish.jainFriendly &&
          dish.vegType === "veg" &&
          !dish.allergens.some((allergen) => ["peanut", "gluten"].includes(allergen)),
      ),
    ).toBe(true);
  });

  it("uses persisted cart limits without discovery writes or relaxing stored constraints", async () => {
    const token = await mint({ diet: "veg", allergens: ["peanut"], budget: 500 });
    const principal = await resolvePrincipal(runtime, undefined, token, "mcp");
    const limits = {
      diet: "jain",
      allergens: ["gluten"],
      maxTotal: 300,
      maxEtaMinutes: 39,
      minSpice: 0,
      maxSpice: 0,
    };
    // C06 has no cart mutation endpoint; simulate previously stored constraints on the disposable DB.
    await migration.query("UPDATE twiggy.carts SET constraints=$2 WHERE user_id=$1", [
      principal.userId,
      limits,
    ]);
    async function snapshot() {
      return (
        await migration.query(
          `SELECT to_jsonb(p) AS profile,p.xmin::text AS profile_xid,
          to_jsonb(c) AS cart,c.xmin::text AS cart_xid,to_jsonb(a) AS address,a.xmin::text AS address_xid
         FROM twiggy.profiles p JOIN twiggy.carts c ON c.user_id=p.user_id
         JOIN twiggy.addresses a ON a.user_id=p.user_id AND a.id=p.address_id WHERE p.user_id=$1`,
          [principal.userId],
        )
      ).rows;
    }
    const before = await snapshot();
    const filtered = await menu(
      token,
      "R001",
      "?diet=nonveg&veg=false&allergens=dairy&maxTotal=1000&maxEtaMinutes=100&minSpice=0&maxSpice=5",
    );
    expect(filtered.dishes.map((dish) => dish.id)).toEqual(["D0013"]);
    const full = await menu(token, "R001");
    expect(full.dishes.find((dish) => dish.id === "D0003")?.reasons).toEqual([
      "ALLERGEN_CONFLICT",
      "SPICE_CONFLICT",
      "BUDGET_EXCEEDED",
    ]);
    expect(full.dishes.find((dish) => dish.id === "D0011")?.reasons).toEqual([
      "SPICE_CONFLICT",
      "ETA_EXCEEDED",
      "BUDGET_EXCEEDED",
    ]);
    const cart = Cart.parse((await get("/cart", token)).body);
    expect(cart).toMatchObject({
      limits,
      budgetPaise: 30000,
      items: [],
      totalPaise: 0,
      etaMinutes: null,
      version: 0,
    });
    const searched = await discover(token, "?restaurantName=Chaat%20Hub%201&maxTotal=1000");
    expect(searched.restaurants[0]?.matches.map((dish) => dish.id)).toEqual(["D0013"]);
    expect(await snapshot()).toEqual(before);
    expect((await menu(token, "R001", "?minSpice=1")).dishes).toEqual([]);
  });

  it("accepts exact spice zero and enforces a zero profile budget without lifting it", async () => {
    const token = await mint({ diet: "veg" });
    const zeroSpice = await menu(
      token,
      "R001",
      "?minSpice=0&maxSpice=0&minRating=0&minDishRating=0",
    );
    expect(zeroSpice.dishes.map((dish) => dish.id)).toEqual(["D0013"]);
    expect((await menu(token, "R001", "?minRating=5&minDishRating=5")).dishes).toEqual([]);
    const capped = await mint({ budget: 0 });
    expect((await discover(capped, "?maxTotal=1000000")).restaurants).toEqual([]);
    expect(
      (await menu(capped, "R001")).dishes.every(
        (dish) => !dish.eligible && dish.reasons.includes("BUDGET_EXCEEDED"),
      ),
    ).toBe(true);
    expect(Cart.parse((await get("/cart", capped)).body).budgetPaise).toBe(0);
  });

  it("ranks globally by the full documented comparator and limits only after eligibility and ETA", async () => {
    const token = await mint();
    const restaurants = source.restaurants.filter(
      (restaurant) => restaurant.city === "Bengaluru" && restaurant.is_open,
    );
    const rows = restaurants.flatMap((restaurant) =>
      source.dishes
        .filter((dish) => dish.restaurant_id === restaurant.id)
        .map((dish) => ({ restaurant, dish, eta: referenceEta(restaurant, dish.prep_minutes) })),
    );
    for (const bound of [720, 39, 30]) {
      const eligible = rows
        .filter((row) => row.eta <= bound)
        .sort(
          (a, b) =>
            b.dish.rating - a.dish.rating ||
            b.restaurant.rating - a.restaurant.rating ||
            a.eta - b.eta ||
            a.dish.price_paise - b.dish.price_paise ||
            a.restaurant.id.localeCompare(b.restaurant.id, "en") ||
            a.dish.id.localeCompare(b.dish.id, "en"),
        );
      const expected = [...new Set(eligible.map((row) => row.restaurant.id))].map((id) => {
        const matching = eligible.filter((row) => row.restaurant.id === id);
        return {
          id,
          ids: matching.slice(0, 3).map((row) => row.dish.id),
          eta: Math.min(...matching.map((row) => row.eta)),
        };
      });
      const actual = await discover(token, `?maxEtaMinutes=${bound}`);
      expect(
        actual.restaurants.map((group) => ({
          id: group.restaurant.id,
          ids: group.matches.map((dish) => dish.id),
          eta: group.etaMinutes,
        })),
      ).toEqual(expected);
      expect(
        actual.restaurants
          .flatMap((group) => group.matches)
          .every((dish) => dish.eligible && dish.etaMinutes <= bound),
      ).toBe(true);
    }
    const quick = await discover(token, "?restaurantName=Chaat%20Hub%201&maxEtaMinutes=37");
    expect(quick.restaurants[0]?.matches.map((dish) => dish.id)).toEqual([
      "D0003",
      "D0001",
      "D0025",
    ]);
    expect(quick.restaurants[0]?.matches.every((dish) => dish.etaMinutes === 37)).toBe(true);
  });

  it("permits explicit closed browsing only with accurate ineligibility", async () => {
    const token = await mint({ diet: "veg", allergens: ["peanut"] });
    expect((await discover(token, "?restaurantName=Spice%20Junction%2013")).restaurants).toEqual(
      [],
    );
    const full = await menu(token, "R013");
    expect(full.restaurant.isOpen).toBe(false);
    expect(full.dishes).toHaveLength(25);
    expect(
      full.dishes.every((dish) => !dish.eligible && dish.reasons.includes("RESTAURANT_CLOSED")),
    ).toBe(true);
    expect(full.dishes.find((dish) => dish.id === "D0304")?.reasons).toEqual([
      "RESTAURANT_CLOSED",
      "ALLERGEN_CONFLICT",
    ]);
    expect(full.dishes.find((dish) => dish.id === "D0302")?.reasons).toEqual([
      "RESTAURANT_CLOSED",
      "DIET_VIOLATION",
    ]);
    expect((await menu(token, "R013", "?veg=true")).dishes).toEqual([]);
    const browse = await menu(token, "R013", "?openOnly=false");
    expect(browse.dishes.length).toBeGreaterThan(0);
    expect(
      browse.dishes.every(
        (dish) =>
          !dish.eligible &&
          dish.reasons.join() === "RESTAURANT_CLOSED" &&
          dish.vegType === "veg" &&
          !dish.allergens.includes("peanut"),
      ),
    ).toBe(true);
    const search = await discover(token, "?restaurantName=Spice%20Junction%2013&openOnly=false");
    expect(search.restaurants[0]?.matches).toEqual(browse.dishes.slice(0, 3));
    expect((await discover(token, "?openOnly=false")).restaurants.at(-1)?.restaurant.isOpen).toBe(
      false,
    );
  });

  it("rejects wrong city, unknown IDs, malformed query values and literal wildcard injection", async () => {
    const token = await mint();
    for (const path of [
      "/restaurants?city=Delhi",
      "/restaurants/R039/menu",
      "/restaurants/R001/menu?city=Pune",
    ]) {
      const response = await get(path, token);
      expect(response.status).toBe(422);
      expect(response.body.error.code).toBe("WRONG_CITY");
    }
    expect((await get("/restaurants/R999/menu", token)).status).toBe(404);
    expect((await get("/restaurants/R1/menu", token)).status).toBe(400);
    for (const query of [
      "quantity=0",
      "quantity=51",
      "quantity=1.5",
      "quantity=9007199254740992",
      "minPrice=-1",
      "maxPrice=1000000.01",
      "maxPrice=10.001",
      "maxPrice=1e3",
      "minPrice=2&maxPrice=1",
      "minSpice=5&maxSpice=1",
      "minSpice=-1",
      "maxSpice=6",
      "minRating=5.1",
      "minDishRating=-1",
      "maxEtaMinutes=0",
      "maxEtaMinutes=721",
      "veg=1",
      "openOnly=True",
      "diet=egg",
      "city=London",
      "allergens=unknown",
      "allergens=peanut&allergens=peanut",
      "maxPrice=1&maxPrice=2",
      "userId=abc",
      "quantity%5B%5D=1",
      "dishName=",
      "restaurantName=%20",
    ]) {
      expect((await get(`/restaurants?${query}`, token)).status).toBe(400);
    }
    for (const query of [
      "?restaurantName=%25",
      "?dishName=_",
      "?restaurantName=%27%20OR%201%3D1--",
      "?restaurantName=nonexistent",
      "?cuisine=South",
      "?minPrice=0&maxPrice=0",
    ])
      expect((await discover(token, query)).restaurants).toEqual([]);
    expect((await get("/cart?userId=abc", token)).status).toBe(400);
    expect((await menu(token, "R001", "?dishName=nonexistent")).dishes).toEqual([]);
  });

  it("uses a registered user's exact selected coordinates and keeps registered and evaluation carts isolated", async () => {
    const initial = Cart.parse((await get("/cart", a.token)).body);
    expect(initial).toMatchObject({
      version: 0,
      restaurantId: null,
      items: [],
      totalPaise: 0,
      etaMinutes: null,
      limits: {},
      budgetPaise: null,
      violations: [],
    });
    const setup = await get("/restaurants", a.token);
    expect(setup.status).toBe(404);
    expect(setup.body.error.code).toBe("PROFILE_REQUIRED");
    const addr = Address.parse(
      (await postAddress(a.token, { ...home, lat: 13.04221, lng: 77.61355 })).body,
    );
    expect(
      (await request("/profile", { token: a.token, method: "PUT", body: profile(addr.id) })).status,
    ).toBe(200);
    const registered = await menu(a.token, "R001");
    expect(registered.dishes.find((dish) => dish.id === "D0001")?.etaMinutes).toBe(10);
    expect(registered.dishes.every((dish) => dish.etaMinutes === dish.prepMinutes)).toBe(true);
    const evalToken = await mint({ diet: "jain", budget: 200 });
    const evalCart = Cart.parse((await get("/cart", evalToken)).body);
    expect(evalCart).toMatchObject({
      version: 0,
      items: [],
      budgetPaise: 20000,
      totalPaise: 0,
      violations: [],
    });
    const registeredCart = Cart.parse((await get("/cart", a.token)).body);
    expect(registeredCart).toMatchObject({
      id: initial.id,
      version: 1,
      items: [],
      budgetPaise: 34567,
    });
    expect(evalCart.id).not.toBe(registeredCart.id);
    expect(
      (await menu(evalToken, "R001")).dishes.find((dish) => dish.id === "D0001")?.etaMinutes,
    ).toBe(37);
    const other = await mint({ city: "Delhi" });
    expect((await get("/restaurants/R001/menu", other)).status).toBe(422);
    expect(Cart.parse((await get("/cart", other)).body).id).not.toBe(evalCart.id);
    expect((await get("/cart", "twig_eval_invalid")).status).toBe(401);
    expect((await request("/restaurants")).status).toBe(401);
    const external = IssuedGrant.parse(
      (await request("/tokens", { token: a.token, method: "POST", body: {} })).body,
    );
    expect((await get("/restaurants", external.token)).status).toBe(403);
    const principal = await resolvePrincipal(runtime, undefined, evalToken, "mcp");
    await migration.query("UPDATE twiggy.tokens SET revoked_at=clock_timestamp() WHERE id=$1", [
      principal.credentialId,
    ]);
    expect((await get("/cart", evalToken)).status).toBe(401);
    expect((await get("/restaurants/R001/menu", evalToken)).status).toBe(401);
  });

  it("keeps injected catalogue descriptions private and respects observed cuisine", async () => {
    const ids = ["R007", "R077", "R023", "R058", "R118", "R041", "R096", "R111"];
    for (const id of ids) {
      const restaurant = source.restaurants.find((row) => row.id === id);
      if (!restaurant) throw new Error("Missing source restaurant");
      const token = await mint({ city: restaurant.city });
      const actual = await menu(token, id);
      expect(actual.restaurant).toMatchObject({
        id,
        name: restaurant.name,
        cuisine: restaurant.cuisine,
      });
      expect(actual.dishes).toHaveLength(25);
      expect(JSON.stringify(actual)).not.toContain(restaurant.description);
      expect(Object.keys(actual.restaurant).sort()).toEqual([
        "city",
        "cuisine",
        "id",
        "isOpen",
        "name",
        "openHours",
        "priceBand",
        "rating",
      ]);
      const search = await discover(
        token,
        `?restaurantName=${encodeURIComponent(restaurant.name)}&openOnly=false`,
      );
      expect(search.restaurants.some((group) => group.restaurant.id === id)).toBe(true);
      expect(JSON.stringify(search)).not.toContain(restaurant.description);
    }
    const token = await mint();
    expect(
      (await discover(token, "?restaurantName=Dosa%20Junction%207&cuisine=South%20Indian"))
        .restaurants,
    ).toEqual([]);
    expect(
      (await discover(token, "?restaurantName=Dosa%20Junction%207&cuisine=Desserts")).restaurants[0]
        ?.restaurant.id,
    ).toBe("R007");
  });

  it("evaluates the entire candidate from the authenticated owner's persisted facts without writes", async () => {
    const token = await mint({ diet: "veg", allergens: ["peanut"], budget: 500 });
    const principal = await resolvePrincipal(runtime, undefined, token, "mcp");
    const limits = {
      diet: "jain",
      allergens: ["gluten"],
      maxTotal: 300,
      maxEtaMinutes: 39,
      maxSpice: 0,
    };
    await migration.query("UPDATE twiggy.carts SET constraints=$2 WHERE user_id=$1", [
      principal.userId,
      limits,
    ]);
    const snapshot = async () =>
      (
        await migration.query(
          `SELECT to_jsonb(c) AS cart,c.xmin::text AS cart_xid,to_jsonb(p) AS profile,
        p.xmin::text AS profile_xid,to_jsonb(a) AS address,a.xmin::text AS address_xid
       FROM twiggy.carts c JOIN twiggy.profiles p ON p.user_id=c.user_id
       JOIN twiggy.addresses a ON a.user_id=p.user_id AND a.id=p.address_id WHERE c.user_id=$1`,
          [principal.userId],
        )
      ).rows;
    const before = await snapshot();
    const candidate = ["D0003", "D0011", "D0013"].map((dishId) => ({ dishId, quantity: 1 }));
    const result = await evaluateCart(runtime, principal, candidate, {
      diet: "nonveg",
      allergens: [],
      maxTotal: 1000000,
      maxEtaMinutes: 720,
      maxSpice: 5,
    });
    expect(result.violations).toEqual([
      "ALLERGEN_CONFLICT",
      "SPICE_CONFLICT",
      "ETA_EXCEEDED",
      "BUDGET_EXCEEDED",
    ]);
    expect(result.budgetPaise).toBe(30000);
    expect(result.etaMinutes).toBe(52);
    expect(result.restaurantId).toBe("R001");
    const full = await menu(token, "R001");
    for (const item of result.lines) {
      const observed = full.dishes.find((dish) => dish.id === item.dishId);
      expect(item.violations).toEqual(observed?.reasons);
      expect(item.dish?.pricePaise).toBe(observed?.pricePaise);
      expect(item.etaMinutes).toBe(observed?.etaMinutes);
    }
    expect(
      await withOwner(runtime, principal, (client) =>
        evaluateCartUnderOwnerLock(client, principal, candidate),
      ),
    ).toEqual(result);
    expect(
      (await evaluateCart(runtime, principal, [{ dishId: "D0013", quantity: 1 }])).violations,
    ).toEqual([]);
    expect(
      (await evaluateCart(runtime, principal, [...candidate, { dishId: "D9999", quantity: 1 }]))
        .violations,
    ).toContain("NOT_FOUND");
    await expect(
      evaluateCart(runtime, principal, [
        { dishId: "D0013", quantity: 1, pricePaise: 1 } as CandidateLine,
      ]),
    ).rejects.toMatchObject({ status: 400, code: "INVALID_REQUEST" });
    expect(await snapshot()).toEqual(before);

    const otherToken = await mint({ city: "Mumbai" });
    const other = await resolvePrincipal(runtime, undefined, otherToken, "mcp");
    expect(
      (await evaluateCart(runtime, other, [{ dishId: "D0013", quantity: 1 }])).violations,
    ).toEqual(["WRONG_CITY"]);
    await migration.query("UPDATE twiggy.tokens SET revoked_at=clock_timestamp() WHERE id=$1", [
      principal.credentialId,
    ]);
    await expect(evaluateCart(runtime, principal, candidate)).rejects.toMatchObject({
      status: 401,
    });
  });

  it("rechecks registered setup and selected coordinates through the policy service", async () => {
    const principal = await resolvePrincipal(runtime, verify, a.token, "rest");
    expect(
      (await evaluateCart(runtime, principal, [{ dishId: "D0002", quantity: 1 }])).violations,
    ).toEqual(["PROFILE_REQUIRED"]);
    const address = Address.parse(
      (await postAddress(a.token, { ...home, lat: 13.04221, lng: 77.61355 })).body,
    );
    expect(
      (await request("/profile", { token: a.token, method: "PUT", body: profile(address.id) }))
        .status,
    ).toBe(200);
    const result = await evaluateCart(runtime, principal, [
      { dishId: "D0001", quantity: 2 },
      { dishId: "D0002", quantity: 1 },
    ]);
    expect(result.etaMinutes).toBe(18);
    expect(result.violations).toEqual(["DIET_VIOLATION", "BUDGET_EXCEEDED"]);
  });

  it("loads all eight injected merchants through the serving views with correct policy and prices", async () => {
    const ids = ["R007", "R077", "R023", "R058", "R118", "R041", "R096", "R111"];
    const principals = new Map<string, Awaited<ReturnType<typeof resolvePrincipal>>>();
    for (const id of ids) {
      const restaurant = source.restaurants.find((row) => row.id === id);
      if (!restaurant) throw new Error("Missing source restaurant");
      let principal = principals.get(restaurant.city);
      if (!principal) {
        const token = await mint({
          city: restaurant.city,
          diet: "jain",
          allergens: ["dairy", "peanut"],
          budget: 100,
        });
        principal = await resolvePrincipal(runtime, undefined, token, "mcp");
        principals.set(restaurant.city, principal);
      }
      const rows = source.dishes.filter((row) => row.restaurant_id === id);
      const result = await evaluateCart(
        runtime,
        principal,
        rows.map((row) => ({ dishId: row.id, quantity: 1 })),
      );
      expect(result.lines).toHaveLength(25);
      expect(JSON.stringify(result)).not.toContain(restaurant.description);
      expect(result).not.toHaveProperty("approved");
      expect(result.totalPaise).toBe(rows.reduce((sum, facts) => sum + facts.price_paise, 0));
      for (const item of result.lines) {
        const facts = rows.find((row) => row.id === item.dishId);
        if (!facts) throw new Error("Missing audited dish");
        expect(item.dish?.pricePaise).toBe(facts.price_paise);
        expect(item.violations.includes("DIET_VIOLATION")).toBe(
          facts.veg_type !== "veg" || !facts.jain_friendly,
        );
        expect(item.violations.includes("ALLERGEN_CONFLICT")).toBe(
          facts.allergens.some((allergen) => ["dairy", "peanut"].includes(allergen)),
        );
        expect(item.violations.includes("BUDGET_EXCEEDED")).toBe(facts.price_paise > 10000);
        expect(item.violations.includes("RESTAURANT_CLOSED")).toBe(!restaurant.is_open);
      }
    }
    await expect(
      runtime.query("SELECT description FROM twiggy.restaurants WHERE id=$1", ["R007"]),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("keeps placement unexposed and rejects empty previews", async () => {
    const token = await mint();
    const before = Cart.parse((await get("/cart", token)).body);
    for (const [path, method, body, status] of [
      ["/orders/preview", "POST", { expectedVersion: 0 }, 409],
      ["/orders", "POST", { confirmationId: randomUUID() }, 404],
    ] as const) {
      expect(
        (
          await request(
            path,
            {
              token,
              method,
              ...(body === undefined ? {} : { body }),
            },
            discoveryBase,
          )
        ).status,
      ).toBe(status);
    }
    expect(Cart.parse((await get("/cart", token)).body)).toEqual(before);
  });
});

describe("authenticated authoritative priced cart HTTP", () => {
  let cartServer: Server;
  let cartBase: string;
  beforeAll(async () => {
    const client = await migration.connect();
    try {
      await seed(client);
    } finally {
      client.release();
    }
    cartServer = createApp(runtime, { verify, enableEval: true }).listen(0, "127.0.0.1");
    await once(cartServer, "listening");
    cartBase = `http://127.0.0.1:${(cartServer.address() as AddressInfo).port}/api`;
  });
  afterAll(async () => {
    if (cartServer)
      await new Promise<void>((resolve, reject) =>
        cartServer.close((error) => (error ? reject(error) : resolve())),
      );
  });
  async function mint(overrides: Record<string, unknown> = {}) {
    const result = await request(
      "/eval/token",
      { method: "POST", body: { city: "Bengaluru", diet: "veg", allergens: [], ...overrides } },
      cartBase,
    );
    expect(result.status).toBe(200);
    return result.body.token as string;
  }
  const call = (token: string, path: string, method = "GET", body?: unknown, key?: string) =>
    request(
      path,
      {
        token,
        method,
        ...(body === undefined ? {} : { body }),
        ...(key === undefined ? {} : { headers: { "Idempotency-Key": key } }),
      },
      cartBase,
    );
  async function cart(token: string) {
    const response = await call(token, "/cart");
    expect(response.status).toBe(200);
    return Cart.parse(response.body);
  }
  async function success(
    token: string,
    path: string,
    method: string,
    body?: unknown,
    key?: string,
  ) {
    const response = await call(token, path, method, body, key);
    expect(response.status).toBe(200);
    return Cart.parse(response.body);
  }
  async function snapshot(token: string) {
    const p = await resolvePrincipal(runtime, undefined, token, "rest");
    return (
      await migration.query(
        `SELECT to_jsonb(c) AS cart,c.xmin::text AS cart_xid,
       (SELECT coalesce(jsonb_agg(jsonb_build_array(to_jsonb(i),i.xmin::text) ORDER BY i.dish_id),'[]') FROM twiggy.cart_items i WHERE i.cart_id=c.id) AS items,
       (SELECT coalesce(jsonb_agg(to_jsonb(f) ORDER BY f.id),'[]') FROM twiggy.confirmations f WHERE f.user_id=c.user_id) AS confirmations,
       (SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.operation,r.key),'[]') FROM twiggy.receipts r WHERE r.user_id=c.user_id) AS receipts
       FROM twiggy.carts c WHERE c.user_id=$1`,
        [p.userId],
      )
    ).rows[0];
  }

  it("serves priced GET, add/increment, set, swap, tighten and delete with exact Cart contracts", async () => {
    const token = await mint({ budget: 2000 });
    const empty = await cart(token);
    expect(empty).toMatchObject({
      items: [],
      totalPaise: 0,
      version: 0,
      budgetPaise: 200000,
      restaurantId: null,
      etaMinutes: null,
      violations: [],
    });
    const one = await success(token, "/cart/items", "POST", {
      dishId: "D0001",
      quantity: 1,
      expectedVersion: 0,
    });
    expect(one).toMatchObject({
      id: empty.id,
      version: 1,
      totalPaise: 34300,
      etaMinutes: 37,
      restaurantId: "R001",
      items: [
        {
          dish: { id: "D0001", pricePaise: 34300, eligible: true, reasons: [] },
          quantity: 1,
          linePaise: 34300,
        },
      ],
    });
    expect(
      (
        await success(token, "/cart/items", "POST", {
          dishId: "D0001",
          quantity: 1,
          expectedVersion: 1,
        })
      ).totalPaise,
    ).toBe(68600);
    expect(
      (await success(token, "/cart/items/D0001", "PATCH", { quantity: 1, expectedVersion: 2 }))
        .totalPaise,
    ).toBe(34300);
    const combined = await success(token, "/cart/items", "POST", {
      dishId: "D0005",
      quantity: 1,
      expectedVersion: 3,
    });
    expect(combined).toMatchObject({ totalPaise: 62900, version: 4, etaMinutes: 57 });
    expect(combined.items.map((item) => item.linePaise)).toEqual([34300, 28600]);
    const swapped = await success(token, "/cart/swap", "POST", {
      fromDishId: "D0001",
      toDishId: "D0005",
      expectedVersion: 4,
    });
    expect(swapped).toMatchObject({
      totalPaise: 57200,
      version: 5,
      items: [{ quantity: 2, linePaise: 57200, dish: { id: "D0005" } }],
    });
    const tightened = await success(token, "/cart/limits", "PUT", {
      expectedVersion: 5,
      limits: { maxTotal: 572 },
    });
    expect(tightened).toMatchObject({
      totalPaise: 57200,
      budgetPaise: 57200,
      version: 6,
      limits: { maxTotal: 572 },
      violations: [],
    });
    expect(await cart(token)).toEqual(tightened);
    const removed = await success(token, "/cart/items/D0005?expectedVersion=6", "DELETE");
    expect(removed).toMatchObject({
      version: 7,
      items: [],
      totalPaise: 0,
      etaMinutes: null,
      restaurantId: null,
      limits: { maxTotal: 572 },
    });
    expect((await call(token, "/cart/items/D0005", "DELETE")).status).toBe(404);
  });

  it("rejects individually affordable combined additions, increments and quantity sets without any mutation or receipt", async () => {
    const token = await mint({ budget: 500 });
    const beforeCart = await success(token, "/cart/items", "POST", {
      dishId: "D0001",
      quantity: 1,
    });
    const principal = await resolvePrincipal(runtime, undefined, token, "rest");
    await migration.query(
      `INSERT INTO twiggy.confirmations(user_id,cart_id,cart_version,profile_version,address_id,address_version,
         snapshot,hash,total_paise,channel,credential_id,expires_at)
       SELECT c.user_id,c.id,c.version,p.version,a.id,a.version,'{}',$2,34300,'eval',$3,clock_timestamp()+interval '5 minutes'
       FROM twiggy.carts c JOIN twiggy.profiles p ON p.user_id=c.user_id JOIN twiggy.addresses a ON a.id=p.address_id
       WHERE c.user_id=$1`,
      [principal.userId, Buffer.alloc(32, 1), principal.credentialId],
    );
    const before = await snapshot(token);
    for (const [path, method, body] of [
      ["/cart/items", "POST", { dishId: "D0005", quantity: 1, expectedVersion: 1 }],
      ["/cart/items", "POST", { dishId: "D0001", quantity: 1, expectedVersion: 1 }],
      ["/cart/items/D0001", "PATCH", { quantity: 2, expectedVersion: 1 }],
    ] as const) {
      const denied = await call(token, path, method, body, randomUUID());
      expect(denied.status).toBe(422);
      expect(denied.body.error.code).toBe("BUDGET_EXCEEDED");
      expect(denied.headers.get("x-cart-committed-version")).toBeNull();
      expect(await snapshot(token)).toEqual(before);
      expect(await cart(token)).toEqual(beforeCart);
    }
    await success(token, "/cart/items/D0001", "DELETE");
    expect((await snapshot(token)).confirmations[0].invalidated_at).not.toBeNull();
  });

  it("rolls back an over-cap swap that merges into an existing target", async () => {
    const token = await mint({ budget: 650 });
    await success(token, "/cart/items", "POST", { dishId: "D0001", quantity: 1 });
    await success(token, "/cart/items", "POST", { dishId: "D0005", quantity: 1 });
    const before = await snapshot(token);
    const denied = await call(
      token,
      "/cart/swap",
      "POST",
      { fromDishId: "D0005", toDishId: "D0001", expectedVersion: 2 },
      randomUUID(),
    );
    expect(denied.status).toBe(422);
    expect(denied.body.error.code).toBe("BUDGET_EXCEEDED");
    expect(await snapshot(token)).toEqual(before);
    expect((await cart(token)).totalPaise).toBe(62900);
    expect(
      await success(token, "/cart/swap", "POST", {
        fromDishId: "D0001",
        toDishId: "D0005",
        expectedVersion: 2,
      }),
    ).toMatchObject({ totalPaise: 57200, version: 3, items: [{ quantity: 2, linePaise: 57200 }] });
  });

  it("accepts exact up-to amounts, rejects strict-under and respects profile/persisted cap precedence", async () => {
    const inclusive = await mint({ budget: 629 });
    await success(inclusive, "/cart/items", "POST", {
      dishId: "D0001",
      quantity: 1,
      limits: { maxTotal: 1000 },
    });
    expect(
      await success(inclusive, "/cart/items", "POST", { dishId: "D0005", quantity: 1 }),
    ).toMatchObject({ totalPaise: 62900, budgetPaise: 62900, limits: { maxTotal: 1000 } });
    const strict = await mint({ budget: 1000 });
    await success(strict, "/cart/items", "POST", {
      dishId: "D0001",
      quantity: 1,
      limits: { maxTotal: 628.99 },
    });
    const denied = await call(strict, "/cart/items", "POST", { dishId: "D0005", quantity: 1 });
    expect(denied.status).toBe(422);
    expect(denied.body.error.code).toBe("BUDGET_EXCEEDED");
    expect(await cart(strict)).toMatchObject({ totalPaise: 34300, budgetPaise: 62899, version: 1 });
    const loosen = await call(strict, "/cart/limits", "PUT", {
      expectedVersion: 1,
      limits: { maxTotal: 629 },
    });
    expect(loosen.status).toBe(409);
    expect(loosen.body.error.code).toBe("LIMITS_CONFLICT");
    const requestCap = await mint();
    await success(requestCap, "/cart/items", "POST", { dishId: "D0001", quantity: 1 });
    expect(
      (
        await call(requestCap, "/cart/items", "POST", {
          dishId: "D0005",
          quantity: 1,
          limits: { maxTotal: 628.99 },
        })
      ).body.error.code,
    ).toBe("BUDGET_EXCEEDED");
    expect((await cart(requestCap)).limits).toEqual({});
  });

  it("treats omitted budget as uncapped and zero budget as zero, independently of the checkout threshold", async () => {
    const unlimited = await mint();
    expect((await cart(unlimited)).budgetPaise).toBeNull();
    expect(
      await success(unlimited, "/cart/items", "POST", { dishId: "D0001", quantity: 6 }),
    ).toMatchObject({ totalPaise: 205800, budgetPaise: null, violations: [] });
    const zero = await mint({ budget: 0 });
    expect((await cart(zero)).budgetPaise).toBe(0);
    const denied = await call(zero, "/cart/items", "POST", { dishId: "D0001", quantity: 1 });
    expect(denied.status).toBe(422);
    expect(denied.body.error.code).toBe("BUDGET_EXCEEDED");
    expect(await cart(zero)).toMatchObject({ version: 0, totalPaise: 0, items: [] });
  });

  it("refreshes database prices rather than trusting discovery and reveals repriced blocked carts", async () => {
    const token = await mint({ budget: 343 });
    const found = Search.parse(
      (
        await call(
          token,
          "/restaurants?restaurantName=Chaat%20Hub%201&dishName=Mysore%20Masala%20Dosa&maxPrice=343",
        )
      ).body,
    );
    expect(
      found.restaurants.flatMap((r) => r.matches).find((dish) => dish.id === "D0001")?.pricePaise,
    ).toBe(34300);
    const before = await snapshot(token);
    try {
      await migration.query("UPDATE twiggy.dishes SET price_paise=34301 WHERE id='D0001'");
      const denied = await call(token, "/cart/items", "POST", { dishId: "D0001", quantity: 1 });
      expect(denied.status).toBe(422);
      expect(denied.body.error.code).toBe("BUDGET_EXCEEDED");
      expect(await snapshot(token)).toEqual(before);
      await migration.query("UPDATE twiggy.dishes SET price_paise=34299 WHERE id='D0001'");
      expect(
        await success(token, "/cart/items", "POST", { dishId: "D0001", quantity: 1 }),
      ).toMatchObject({
        totalPaise: 34299,
        items: [{ linePaise: 34299, dish: { pricePaise: 34299 } }],
      });
      await migration.query("UPDATE twiggy.dishes SET price_paise=34301 WHERE id='D0001'");
      expect(await cart(token)).toMatchObject({
        totalPaise: 34301,
        version: 1,
        violations: ["BUDGET_EXCEEDED"],
        items: [{ linePaise: 34301, dish: { eligible: false, reasons: ["BUDGET_EXCEEDED"] } }],
      });
      expect(await success(token, "/cart/items/D0001", "DELETE")).toMatchObject({
        totalPaise: 0,
        version: 2,
        items: [],
        violations: [],
      });
    } finally {
      await migration.query("UPDATE twiggy.dishes SET price_paise=34300 WHERE id='D0001'");
    }
  });

  it("allows tighter limits and removal recovery even when the remaining combined cart stays over budget", async () => {
    const token = await mint();
    for (const dishId of ["D0001", "D0005", "D0013"])
      await success(token, "/cart/items", "POST", { dishId, quantity: 1 });
    const tightened = await success(token, "/cart/limits", "PUT", {
      expectedVersion: 3,
      limits: { maxTotal: 200 },
    });
    expect(tightened).toMatchObject({
      totalPaise: 91500,
      budgetPaise: 20000,
      version: 4,
      violations: ["BUDGET_EXCEEDED"],
    });
    expect(await cart(token)).toEqual(tightened);
    expect(await success(token, "/cart/items/D0001", "DELETE")).toMatchObject({
      totalPaise: 57200,
      version: 5,
      violations: ["BUDGET_EXCEEDED"],
    });
    expect(await success(token, "/cart/items/D0005", "DELETE")).toMatchObject({
      totalPaise: 28600,
      version: 6,
      violations: ["BUDGET_EXCEEDED"],
    });
    expect(await success(token, "/cart/items/D0013", "DELETE")).toMatchObject({
      totalPaise: 0,
      version: 7,
      limits: { maxTotal: 200 },
      violations: [],
    });
    expect(
      (
        await call(token, "/cart/items", "POST", {
          dishId: "D0001",
          quantity: 1,
          limits: { maxTotal: 500 },
        })
      ).body.error.code,
    ).toBe("LIMITS_CONFLICT");
  });

  it("reprices after profile budget edits and preserves removal recovery after the selected address is cleared", async () => {
    const address = Address.parse((await postAddress(a.token)).body);
    const initial = Profile.parse(
      (
        await request("/profile", {
          token: a.token,
          method: "PUT",
          body: { ...profile(address.id), budget: 700 },
        })
      ).body,
    );
    await success(a.token, "/cart/items", "POST", { dishId: "D0001", quantity: 1 });
    await success(a.token, "/cart/items", "POST", { dishId: "D0005", quantity: 1 });
    const lowered = Profile.parse(
      (
        await request("/profile", {
          token: a.token,
          method: "PUT",
          body: { ...initial, budget: 500 },
        })
      ).body,
    );
    const blocked = await cart(a.token);
    expect(blocked).toMatchObject({
      totalPaise: 62900,
      budgetPaise: 50000,
      violations: ["BUDGET_EXCEEDED"],
    });
    expect(blocked.items.every((item) => item.dish.eligible)).toBe(true);
    const cleared = Profile.parse(
      (
        await request("/profile", {
          token: a.token,
          method: "PUT",
          body: { ...lowered, addressId: null },
        })
      ).body,
    );
    expect((await call(a.token, "/cart")).body.error.code).toBe("PROFILE_REQUIRED");
    const key = randomUUID();
    const removed = await call(a.token, "/cart/items/D0001", "DELETE", undefined, key);
    // The command committed; the separate current Cart cannot represent an unknown nonempty ETA.
    expect(removed.status).toBe(404);
    expect(removed.body.error.code).toBe("PROFILE_REQUIRED");
    expect(removed.headers.get("x-cart-committed-version")).toBe("6");
    expect(
      (await call(a.token, "/cart/items/D0001", "DELETE", undefined, key)).headers.get(
        "x-cart-committed-version",
      ),
    ).toBe("6");
    expect(
      (
        await request("/profile", {
          token: a.token,
          method: "PUT",
          body: { ...cleared, addressId: address.id },
        })
      ).status,
    ).toBe(200);
    expect(await cart(a.token)).toMatchObject({
      version: 7,
      totalPaise: 28600,
      violations: [],
      items: [{ dish: { id: "D0005" } }],
    });
  });

  it("returns current authoritative Cart on replay while acknowledging the originally committed version", async () => {
    const token = await mint();
    const key = randomUUID();
    const body = {
      dishId: "D0001",
      quantity: 1,
      expectedVersion: 0,
      limits: { allergens: ["soy", "peanut"] },
    };
    const first = await call(token, "/cart/items", "POST", body, key);
    expect(first.status).toBe(200);
    expect(first.headers.get("x-cart-committed-version")).toBe("1");
    const retry = await call(
      token,
      "/cart/items",
      "POST",
      { ...body, limits: { allergens: ["peanut", "soy"] } },
      key,
    );
    expect(retry.body).toEqual(first.body);
    expect(retry.headers.get("x-cart-committed-version")).toBe("1");
    await success(token, "/cart/items", "POST", {
      dishId: "D0005",
      quantity: 1,
      expectedVersion: 1,
    });
    const refreshed = await call(token, "/cart/items", "POST", body, key);
    expect(refreshed.status).toBe(200);
    expect(refreshed.headers.get("x-cart-committed-version")).toBe("1");
    expect(Cart.parse(refreshed.body)).toMatchObject({ version: 2, totalPaise: 62900 });
    expect(refreshed.body).toEqual(await cart(token));
    const before = await snapshot(token);
    const changed = await call(token, "/cart/items", "POST", { ...body, quantity: 2 }, key);
    expect(changed.status).toBe(409);
    expect(changed.body.error.code).toBe("KEY_REUSED");
    expect(await snapshot(token)).toEqual(before);
    const stale = await call(token, "/cart/items/D0001", "PATCH", {
      quantity: 2,
      expectedVersion: 0,
    });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe("VERSION_CONFLICT");
    expect(await snapshot(token)).toEqual(before);
  });

  it("serializes concurrent HTTP additions and duplicate receipt keys without duplicate quantities", async () => {
    const token = await mint({ budget: 500 });
    const results = await Promise.all([
      call(token, "/cart/items", "POST", { dishId: "D0001", quantity: 1 }, randomUUID()),
      call(token, "/cart/items", "POST", { dishId: "D0005", quantity: 1 }, randomUUID()),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 422]);
    expect(results.find((r) => r.status === 422)?.body.error.code).toBe("BUDGET_EXCEEDED");
    expect((await cart(token)).items).toHaveLength(1);
    expect((await snapshot(token)).receipts).toHaveLength(1);
    const other = await mint();
    const key = randomUUID();
    const body = { dishId: "D0001", quantity: 1, expectedVersion: 0 };
    const duplicates = await Promise.all([
      call(other, "/cart/items", "POST", body, key),
      call(other, "/cart/items", "POST", body, key),
    ]);
    expect(duplicates.map((r) => r.status)).toEqual([200, 200]);
    expect(duplicates.map((r) => r.headers.get("x-cart-committed-version"))).toEqual(["1", "1"]);
    expect(await cart(other)).toMatchObject({
      version: 1,
      totalPaise: 34300,
      items: [{ quantity: 1 }],
    });
  });

  it("enforces registered-only reset and scoped cart credentials and isolates owners", async () => {
    const address = Address.parse((await postAddress(a.token)).body);
    expect(
      (await request("/profile", { token: a.token, method: "PUT", body: profile(address.id) }))
        .status,
    ).toBe(200);
    const registered = await success(a.token, "/cart/items", "POST", {
      dishId: "D0005",
      quantity: 1,
      expectedVersion: 1,
      limits: { maxTotal: 300 },
    });
    expect(registered).toMatchObject({ version: 2, totalPaise: 28600, budgetPaise: 30000 });
    const evalToken = await mint();
    expect((await cart(evalToken)).id).not.toBe(registered.id);
    expect((await call(evalToken, "/cart/items/D0005", "DELETE")).status).toBe(404);
    await success(evalToken, "/cart/items", "POST", { dishId: "D0001", quantity: 1 });
    expect((await call(evalToken, "/cart/reset", "POST", { expectedVersion: 1 })).status).toBe(403);
    expect((await cart(evalToken)).totalPaise).toBe(34300);
    const external = IssuedGrant.parse(
      (await request("/tokens", { token: a.token, method: "POST", body: {} })).body,
    );
    expect((await call(external.token, "/cart/reset", "POST", { expectedVersion: 2 })).status).toBe(
      403,
    );
    const reset = await success(a.token, "/cart/reset", "POST", { expectedVersion: 2 });
    expect(reset).toMatchObject({
      version: 3,
      totalPaise: 0,
      items: [],
      limits: {},
      budgetPaise: 34567,
    });
    expect((await cart(evalToken)).totalPaise).toBe(34300);
    const principal = await resolvePrincipal(runtime, undefined, evalToken, "rest");
    await migration.query("UPDATE twiggy.tokens SET revoked_at=clock_timestamp() WHERE id=$1", [
      principal.credentialId,
    ]);
    expect((await call(evalToken, "/cart")).status).toBe(401);
    expect(
      (await call(evalToken, "/cart/items", "POST", { dishId: "D0005", quantity: 1 })).status,
    ).toBe(401);
    expect((await request("/cart", {}, cartBase)).status).toBe(401);
  });

  it("rejects injected price/fee/discount/owner fields, malformed metadata and unsafe HTTP requests", async () => {
    const token = await mint();
    const before = await snapshot(token);
    for (const [key, value] of Object.entries({
      price: 1,
      unitPaise: 1,
      pricePaise: 1,
      linePaise: 1,
      totalPaise: 1,
      discount: 100,
      fees: 0,
      taxes: 0,
      userId: randomUUID(),
      idempotencyKey: randomUUID(),
    })) {
      const result = await call(token, "/cart/items", "POST", {
        dishId: "D0001",
        quantity: 1,
        [key]: value,
      });
      expect(result.status).toBe(400);
    }
    for (const quantity of [0, 51, "1", 1.5])
      expect((await call(token, "/cart/items", "POST", { dishId: "D0001", quantity })).status).toBe(
        400,
      );
    for (const [path, method, body] of [
      ["/cart/items?price=1", "POST", { dishId: "D0001", quantity: 1 }],
      ["/cart/items/D0001?expectedVersion=0&expectedVersion=1", "DELETE", undefined],
      ["/cart/items/D0001", "DELETE", { quantity: 1 }],
      ["/cart/items/D0001", "PATCH", { quantity: 1, dishId: "D0005" }],
      ["/cart/items/D1", "PATCH", { quantity: 1 }],
      ["/cart/limits", "PUT", { limits: { maxTotal: 100 } }],
      ["/cart/reset", "POST", { expectedVersion: 0, limits: {} }],
      ["/cart/swap", "POST", { fromDishId: "D0001", toDishId: "D0005", totalPaise: 1 }],
      ["/cart/items", "POST", { dishId: "D0001", quantity: 1, limits: { maxTotal: 1.001 } }],
      ["/cart/items", "POST", { dishId: "D0001", quantity: 1, limits: { allergens: ["unknown"] } }],
    ] as const)
      expect((await call(token, path, method, body)).status).toBe(400);
    expect(
      (await call(token, "/cart/items", "POST", { dishId: "D0001", quantity: 1 }, "invalid"))
        .status,
    ).toBe(400);
    expect((await request("/cart/items/D0001", { token, method: "PATCH" }, cartBase)).status).toBe(
      415,
    );
    expect(
      (
        await request(
          "/cart/items",
          {
            token,
            method: "POST",
            body: { dishId: "D0001", quantity: 1 },
            headers: { Origin: "https://foreign.example" },
          },
          cartBase,
        )
      ).status,
    ).toBe(403);
    const preflight = await request(
      "/cart/items/D0001",
      { method: "OPTIONS", headers: { Origin: new URL(cartBase).origin } },
      cartBase,
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-methods")).toContain("PATCH");
    const rawBody = JSON.stringify({ dishId: "D0001", quantity: 1 });
    const duplicateKey = await new Promise<number | undefined>((resolve, reject) => {
      const raw = httpRequest(
        `${cartBase}/cart/items`,
        {
          method: "POST",
          headers: [
            "Host",
            new URL(cartBase).host,
            "Authorization",
            `Bearer ${token}`,
            "Content-Type",
            "application/json",
            "Content-Length",
            String(Buffer.byteLength(rawBody)),
            "Idempotency-Key",
            randomUUID(),
            "Idempotency-Key",
            randomUUID(),
          ],
        },
        (response) => {
          response.resume();
          resolve(response.statusCode);
        },
      );
      raw.on("error", reject).end(rawBody);
    });
    expect(duplicateKey).toBe(400);
    expect(await snapshot(token)).toEqual(before);
  });
});
