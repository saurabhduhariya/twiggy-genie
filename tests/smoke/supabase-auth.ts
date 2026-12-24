import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { createClient } from "../../apps/server/node_modules/@supabase/supabase-js/dist/index.mjs";
import { supabaseVerifier } from "../../apps/server/src/auth/supabase.ts";
import { createPool, transaction } from "../../apps/server/src/db/pool.ts";
import { Cart } from "../../apps/server/src/http/contracts.ts";
import { createApp } from "../../apps/server/src/main.ts";
import { assertDisposable, testTargets } from "../../ops/db/targets.ts";

async function verify() {
  const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_TEST_EMAIL, SUPABASE_TEST_PASSWORD } =
    process.env;
  assert(process.argv.slice(2).join(" ") === "--authorized-account");
  assert(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY && SUPABASE_TEST_EMAIL && SUPABASE_TEST_PASSWORD);
  const verify = supabaseVerifier(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
  const targets = testTargets();
  const admin = createPool(targets.admin, "migration");
  try {
    await transaction(admin, (client) => assertDisposable(client, targets.tokenHash));
  } finally {
    await admin.end();
  }
  const runtime = createPool(targets.runtime);
  const client = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: (input, init) =>
        fetch(input, {
          ...init,
          redirect: "error",
          signal: AbortSignal.timeout(12000),
        }),
    },
  });
  const server = createApp(runtime, { verify }).listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/cart`;
    const login = await client.auth.signInWithPassword({
      email: SUPABASE_TEST_EMAIL,
      password: SUPABASE_TEST_PASSWORD,
    });
    assert(!login.error && login.data.session && login.data.user.email_confirmed_at);
    const request = (token?: string) =>
      fetch(url, {
        signal: AbortSignal.timeout(6000),
        ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
      });
    const first = await request(login.data.session.access_token);
    assert.equal(first.status, 200);
    const cart = Cart.parse(await first.json());
    const refreshed = await client.auth.refreshSession();
    assert(!refreshed.error && refreshed.data.session);
    const after = await request(refreshed.data.session.access_token);
    assert.equal(after.status, 200);
    assert.equal(Cart.parse(await after.json()).id, cart.id);
    assert(!(await client.auth.signOut({ scope: "local" })).error);
    assert.equal((await client.auth.getSession()).data.session, null);
    assert.equal((await request()).status, 401);
    const revoked = await client.auth.refreshSession({
      refresh_token: refreshed.data.session.refresh_token,
    });
    assert(revoked.error && !revoked.data.session);
    console.log(
      "Live Supabase verified-account sign-in, Auth lookup, owner cart, refresh, local logout and refresh revocation passed",
    );
  } finally {
    await client.auth.signOut({ scope: "local" }).catch(() => {});
    await new Promise<void>((done) => server.close(() => done()));
    await runtime.end();
  }
}

await verify().catch(() => {
  // Supabase errors can include private subjects or endpoint information.
  console.error(
    "Live Auth verification failed. Check the authorized account, provider and disposable database.",
  );
  process.exitCode = 1;
});
