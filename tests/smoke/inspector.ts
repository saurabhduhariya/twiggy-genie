import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, unlink, rmdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { z } from "../../apps/server/node_modules/zod/index.js";
import { mcp } from "../../apps/server/src/http/contracts.ts";
import { legacy, mint, modern } from "../mcp/client.ts";
import { usingCompiledServer } from "./compiled-mcp.ts";

const exec = promisify(execFile);
const inspector = process.env.MCP_INSPECTOR_BIN ?? "mcp-inspector";
const version = "2.15.0";
const output = z.object({ result: z.unknown() });
const names = z.object({ tools: z.array(z.object({ name: z.string() })) });
const protocol = z.object({ protocolVersion: z.string() });
const structured = z.object({ structuredContent: z.unknown(), isError: z.boolean().optional() });

async function run(args: string[], step: string) {
  try {
    const { stdout } = await exec(inspector, ["--cli", ...args], { timeout: 15_000 });
    return stdout;
  } catch {
    throw new Error(`Inspector failed at ${step}`);
  }
}

try {
  assert.equal((await run(["--version"], "version")).trim(), version);
  const { stdout: implementation } = await exec("git", ["rev-parse", "HEAD"]);
  await usingCompiledServer(async (base) => {
    const endpoint = `${base}/mcp`;
    const dir = await mkdtemp(join(tmpdir(), "twiggy-inspector-"));
    const config = join(dir, "session.json");
    try {
      for (const era of [legacy, modern]) {
        const token = await mint(base);
        await writeFile(
          config,
          JSON.stringify({
            mcpServers: {
              twiggy: {
                type: "http",
                url: endpoint,
                headers: { Authorization: `Bearer ${token}` },
                protocolEra: era === modern ? "modern" : "legacy",
                suppressNotificationStream: true,
              },
            },
          }),
          { mode: 0o600 },
        );

        async function inspect(step: string, ...args: string[]) {
          const raw = await run(
            ["--config", config, "--server", "twiggy", "--format", "json", ...args],
            step,
          );
          return output.parse(JSON.parse(raw)).result;
        }

        const negotiated = protocol.parse(await inspect("handshake", "--method", "initialize"));
        assert.equal(negotiated.protocolVersion, era);
        const tools = names
          .parse(await inspect("list", "--method", "tools/list"))
          .tools.map((t) => t.name)
          .sort();
        assert.deepEqual(tools, Object.keys(mcp.mcpInputs).sort());
        const menuWire = structured.parse(
          await inspect(
            "menu",
            "--method",
            "tools/call",
            "--tool-name",
            "get_menu",
            "--tool-arg",
            "restaurant_id=R001",
          ),
        );
        const menu = mcp.mcpOutputs.get_menu.parse(menuWire.structuredContent);
        assert(menu.ok && !menuWire.isError && menu.data.dishes.length === 25);
        const cartWire = structured.parse(
          await inspect("cart", "--method", "tools/call", "--tool-name", "view_cart"),
        );
        const cart = mcp.mcpOutputs.view_cart.parse(cartWire.structuredContent);
        assert(cart.ok && !cartWire.isError && cart.data.items.length === 0);
        console.log(
          JSON.stringify({
            inspectorVersion: version,
            method: "Official MCP Inspector CLI",
            transport: "Streamable HTTP",
            endpoint,
            timestamp: new Date().toISOString(),
            implementation: implementation.trim(),
            protocol: negotiated.protocolVersion,
            tools,
            results: [
              {
                name: "get_menu",
                ok: true,
                restaurant: menu.data.restaurant.id,
                dishCount: menu.data.dishes.length,
              },
              {
                name: "view_cart",
                ok: true,
                items: cart.data.items.length,
                totalPaise: cart.data.total_paise,
              },
            ],
          }),
        );
      }
    } finally {
      await unlink(config).catch(() => {});
      await rmdir(dir);
    }
  });
} catch (error) {
  const message =
    error instanceof Error && error.message.startsWith("Inspector failed at ")
      ? error.message
      : "Inspector verification did not satisfy its version, protocol or response assertions";
  console.error(message);
  process.exitCode = 1;
}
