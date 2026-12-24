import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { Id } from "../http/contracts.ts";
import { HttpError, unauthorized, unavailable } from "../http/errors.ts";

const audience = z.union([
  z.literal("authenticated"),
  z.array(z.string()).refine((values) => values.includes("authenticated")),
]);
const claimsSchema = z.object({
  sub: Id,
  iss: z.string(),
  aud: audience,
  role: z.literal("authenticated"),
  exp: z.int().positive(),
  nbf: z.int().optional(),
  is_anonymous: z.boolean().optional(),
});
const providerUser = z.object({
  id: Id,
  aud: audience,
  role: z.literal("authenticated"),
  is_anonymous: z.boolean().optional(),
});

function decodeClaims(jwt: string): unknown {
  const parts = jwt.split(".");
  if (parts.length !== 3 || !parts.every((part) => /^[A-Za-z0-9_-]+$/.test(part)))
    throw unauthorized();
  try {
    return JSON.parse(Buffer.from(parts[1] ?? "", "base64url").toString("utf8"));
  } catch {
    throw unauthorized();
  }
}

export type VerifiedIdentity = Readonly<{ subject: string; expiresAt: Date }>;
export type VerifyAccessToken = (jwt: string) => Promise<VerifiedIdentity>;
// The only seam is the authenticated Auth-server user lookup. Claims checks stay in production code.
export type LookupUser = (jwt: string) => Promise<unknown>;

export function accessTokenVerifier(issuer: string, lookup: LookupUser): VerifyAccessToken {
  return async (jwt) => {
    const claims = claimsSchema.safeParse(decodeClaims(jwt));
    const now = Math.floor(Date.now() / 1000);
    if (
      !claims.success ||
      claims.data.iss !== issuer ||
      claims.data.exp <= now ||
      !Number.isFinite(new Date(claims.data.exp * 1000).getTime()) ||
      (claims.data.nbf !== undefined && claims.data.nbf > now) ||
      claims.data.is_anonymous
    )
      throw unauthorized();
    const verified = providerUser.safeParse(await lookup(jwt));
    if (
      !verified.success ||
      verified.data.id.toLowerCase() !== claims.data.sub.toLowerCase() ||
      verified.data.is_anonymous ||
      claims.data.exp * 1000 <= Date.now()
    )
      throw unauthorized();
    return Object.freeze({
      subject: verified.data.id,
      expiresAt: new Date(claims.data.exp * 1000),
    });
  };
}

export function supabaseVerifier(urlValue: string, key: string): VerifyAccessToken {
  const url = new URL(urlValue);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  ) {
    throw new Error("Invalid Supabase project URL");
  }
  if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) {
    const legacy = z.object({ role: z.literal("anon") }).safeParse(decodeClaims(key));
    if (!legacy.success) throw new Error("Invalid Supabase publishable key");
  }
  const client = createClient(url.origin, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: (input, init) => {
        const timeout = AbortSignal.timeout(3000);
        return fetch(input, {
          ...init,
          redirect: "error",
          signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
        });
      },
    },
  });
  return accessTokenVerifier(`${url.origin}/auth/v1`, async (jwt) => {
    try {
      const { data, error } = await client.auth.getUser(jwt);
      if (error) {
        if (
          error.status === 400 ||
          error.status === 401 ||
          error.status === 403 ||
          error.status === 422
        )
          throw unauthorized();
        if (error.status === 429)
          throw new HttpError(429, "RATE_LIMITED", "Authentication temporarily rate limited", true);
        throw unavailable();
      }
      return data.user;
    } catch (error) {
      if (error instanceof HttpError) throw error;
      // Provider/network failures never create an authenticated principal.
      throw unavailable();
    }
  });
}
