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
