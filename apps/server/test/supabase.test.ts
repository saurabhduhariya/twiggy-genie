import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { supabaseVerifier } from "../src/auth/supabase.ts";

const project = "https://fixture.supabase.co";
const key = "sb_publishable_fixture";
const sub = randomUUID();
function jwt(issuer = `${project}/auth/v1`) {
  const claims = {
    sub,
    iss: issuer,
    aud: "authenticated",
    role: "authenticated",
    exp: Math.floor(Date.now() / 1000) + 60,
  };
  return `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.fixture`;
}
afterEach(() => vi.unstubAllGlobals());

describe("Supabase SDK adapter at the Auth network boundary", () => {
  it("uses getUser with the exact access token and configured project, with redirects disabled", async () => {
    const token = jwt();
    const mockFetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      Response.json({ id: sub, aud: "authenticated", role: "authenticated", is_anonymous: false }),
    );
    vi.stubGlobal("fetch", mockFetch);
    const verify = supabaseVerifier(project, key);
    const identity = await verify(token);
    expect(identity.subject).toBe(sub);
    expect(identity.expiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [input, init] = mockFetch.mock.calls[0] ?? [];
    expect(String(input)).toBe(`${project}/auth/v1/user`);
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe(`Bearer ${token}`);
    expect(headers.get("apikey")).toBe(key);
    expect(init?.redirect).toBe("error");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("rejects an invalid provider credential and avoids contacting a foreign issuer", async () => {
    const mockFetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      Response.json({ msg: "Invalid JWT", error_code: "bad_jwt" }, { status: 401 }),
    );
    vi.stubGlobal("fetch", mockFetch);
    const verify = supabaseVerifier(project, key);
    await expect(verify(jwt("https://foreign.supabase.co/auth/v1"))).rejects.toMatchObject({
      status: 401,
    });
    expect(mockFetch).not.toHaveBeenCalled();
    await expect(verify(jwt())).rejects.toMatchObject({ status: 401 });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("fails closed if the Auth service is unavailable", async () => {
    const mockFetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      Response.json({ msg: "Unavailable" }, { status: 503 }),
    );
    vi.stubGlobal("fetch", mockFetch);
    await expect(supabaseVerifier(project, key)(jwt())).rejects.toMatchObject({ status: 503 });
  });

  it("rejects an insecure project URL and a secret API key", () => {
    expect(() => supabaseVerifier("http://fixture.supabase.co", key)).toThrow();
    expect(() => supabaseVerifier(project, "sb_secret_fixture")).toThrow();
  });
});
