import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import type expressType from "express";
import { accessTokenVerifier } from "../../apps/server/src/auth/supabase.ts";

const express: typeof expressType = createRequire(
  new URL("../../apps/server/package.json", import.meta.url),
)("express");
const password = "fixture-password-only";
export const authenticationKey = "sb_publishable_twiggy_loopback_fixture";

export function fixtureAuth(origin: string) {
  const router = express.Router();
  const users = new Map<string, { id: string; email: string; confirmed: boolean }>();
  const sessions = new Map<string, ReturnType<typeof account>>();
  const refresh = new Map<string, ReturnType<typeof account>>();
  const issuer = `${origin}/auth/v1`;
  const buffer = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

  function account(
    email: string,
    confirmed: boolean,
  ): { id: string; email: string; confirmed: boolean } {
    return { id: randomUUID(), email, confirmed };
  }
  function providerUser(user: ReturnType<typeof account>) {
    const stamp = new Date().toISOString();
    return {
      id: user.id,
      aud: "authenticated",
      role: "authenticated",
      email: user.email,
      is_anonymous: false,
      email_confirmed_at: user.confirmed ? stamp : null,
      app_metadata: { provider: "email", providers: ["email"] },
      user_metadata: {},
      created_at: stamp,
    };
  }
  function issue(user: ReturnType<typeof account>, short = false) {
    // The controlled provider recognizes its issued handles. The production
    // backend still parses claims and looks the bearer up at its Auth seam.
    const exp = Math.floor(Date.now() / 1000) + (short ? 45 : 600);
    const jwt = `${buffer({ typ: "JWT", alg: "HS256" })}.${buffer({
      sub: user.id,
      iss: issuer,
      role: "authenticated",
      aud: "authenticated",
      exp,
      jti: randomUUID(),
    })}.${Buffer.from(randomUUID()).toString("base64url")}`;
    const refreshToken = randomUUID();
    sessions.set(jwt, user);
    refresh.set(refreshToken, user);
    return {
      access_token: jwt,
      refresh_token: refreshToken,
      expires_at: exp,
      expires_in: exp - Math.floor(Date.now() / 1000),
      token_type: "bearer",
      user: providerUser(user),
    };
  }
  function invalid(res: import("express").Response, code = "invalid_credentials") {
    return res.status(400).json({ code, error_code: code, msg: "Fixture denied the request" });
  }

  router.use(express.json({ limit: "4kb" }), (req, res, next) => {
    if (req.get("apikey") !== authenticationKey) {
      res.sendStatus(401);
      return;
    }
    res.set("Cache-Control", "no-store");
    next();
  });
  router.post("/signup", (req, res) => {
    const { email, password: input } = req.body;
    if (!/^new-[a-z0-9-]+@example\.test$/.test(email) || input !== password) return invalid(res);
    const user = account(email, false);
    users.set(email, user);
    return res.json({ user: providerUser(user), session: null });
  });
  router.post("/token", (req, res) => {
    if (req.query.grant_type === "refresh_token") {
      const user = refresh.get(req.body.refresh_token);
      if (!user) return invalid(res, "refresh_token_not_found");
      refresh.delete(req.body.refresh_token);
      return res.json(issue(user));
    }
    const email = req.body.email;
    if (
      req.query.grant_type !== "password" ||
      typeof email !== "string" ||
      !/^(?:active|refresh|new)-[a-z0-9-]+@example\.test$/.test(email) ||
      req.body.password !== password
    )
      return invalid(res);
    const user = users.get(email) ?? account(email, !email.startsWith("new-"));
    if (!user.confirmed) return invalid(res, "email_not_confirmed");
    users.set(email, user);
    return res.json(issue(user, user.email.startsWith("refresh-")));
  });
  router.get("/user", (req, res) => {
    const user = sessions.get(req.get("Authorization")?.slice(7) ?? "");
    if (!user) return res.sendStatus(401);
    return res.json(providerUser(user));
  });
  router.post("/logout", (req, res) => {
    const key = req.get("Authorization")?.slice(7) ?? "";
    const user = sessions.get(key);
    sessions.delete(key);
    for (const [id, associated] of refresh) if (associated === user) refresh.delete(id);
    res.status(204).end();
  });

  return {
    router,
    verify: accessTokenVerifier(issuer, async (jwt) => {
      const user = sessions.get(jwt);
      return user && providerUser(user);
    }),
  };
}
