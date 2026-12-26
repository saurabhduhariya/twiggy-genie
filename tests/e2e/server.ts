import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../../apps/server/src/main.ts";
import { createPool, transaction } from "../../apps/server/src/db/pool.ts";
import { createGenie } from "../../apps/server/src/genie/controller.ts";
import type { Provider } from "../../apps/server/src/genie/provider.ts";
import { createChatRoutes } from "../../apps/server/src/http/chat.ts";
import { serveWeb } from "../../apps/server/src/http/web.ts";
import { createOrderStreams } from "../../apps/server/src/orders/events.ts";
import { startSimulator } from "../../apps/server/src/worker/simulator.ts";
import { assertDisposable, testTargets } from "../../ops/db/targets.ts";
import { authenticationKey, fixtureAuth } from "./auth-fixture.ts";

const origin = "http://127.0.0.1:3201";
const directory = mkdtempSync(join(tmpdir(), "twiggy-browser-e2e-"));
const target = testTargets();
const admin = createPool(target.admin, "migration");
try {
  await transaction(admin, (client) => assertDisposable(client, target.tokenHash));
} finally {
  await admin.end();
}

const provider: Provider = {
  async interpret(text) {
    const match = /mysore masala dosa|idli sambar|chole bhature|paneer/i.exec(text);
    const merchant = /chaat hub 1|dosa co 25/i.exec(text);
    const span = (hit: RegExpExecArray | null) =>
      hit ? { start: hit.index, end: hit.index + hit[0].length, text: hit[0] } : null;
    const intent = /^make\b/i.test(text)
      ? "quantity"
      : /^swap\b/i.test(text)
        ? "swap"
        : /^(?:add|order)\b/i.test(text)
          ? "order"
          : /^something nice$/i.test(text)
            ? "clarify"
            : "browse";
    return {
      intent,
      dish: span(match),
      restaurant: span(merchant),
      cuisine: null,
      preference: "none",
    };
  },
  async compose() {
    return { lead: "options", preferredIndex: null };
  },
};

try {
  execFileSync(
    "pnpm",
    ["--filter", "@twiggy/web", "exec", "vite", "build", "--outDir", directory],
    {
      env: {
        ...process.env,
        VITE_SUPABASE_URL: origin,
        VITE_SUPABASE_PUBLISHABLE_KEY: authenticationKey,
      },
      stdio: "inherit",
    },
  );
  const runtime = createPool(target.runtime);
  const auth = fixtureAuth(origin);
  const streams = createOrderStreams();
  const routes = createChatRoutes(createGenie(runtime, `${origin}/mcp`, provider));
  const app = createApp(runtime, { verify: auth.verify, chat: routes, demoClock: true }, streams);
  app.use("/auth/v1", auth.router);
  serveWeb(app, directory, origin);
  const server = app.listen(3201, "127.0.0.1");
  await once(server, "listening");
  const simulator = startSimulator(runtime);
  const stop = () => {
    void Promise.allSettled([simulator.stop(), streams.stop(), routes.stop()]);
    server.close();
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  const closed = once(server, "close");
  await closed;
  await Promise.all([simulator.stop(), streams.stop(), routes.stop()]);
  await runtime.end();
} finally {
  rmSync(directory, { recursive: true, force: true });
}
