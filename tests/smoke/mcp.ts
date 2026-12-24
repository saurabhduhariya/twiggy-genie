import { connect, legacy, mint, modern } from "../mcp/client.ts";
import { journey } from "../mcp/journey.ts";
import { usingCompiledServer } from "./compiled-mcp.ts";

function target(value: string | undefined, path: string) {
  try {
    if (!value) throw new Error();
    const url = new URL(value);
    const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
    if (
      (url.protocol !== "https:" && !(local && url.protocol === "http:")) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== path
    )
      throw new Error();
    return url.origin;
  } catch {
    throw new Error("Provide an explicit HTTPS MCP URL and API origin. Local HTTP is supported.");
  }
}

async function smoke(mcpBase: string, apiBase: string, era: string, supplied?: string) {
  const token = supplied ?? (await mint(apiBase));
  if (!/^twig_eval_[A-Za-z0-9_-]{43}$/.test(token))
    throw new Error("Smoke requires an authorized evaluation bearer");
  const client = await connect(mcpBase, token, era);
  try {
    const evidence = await journey(client, apiBase, token);
    console.log(JSON.stringify({ endpoint: `${mcpBase}/mcp`, ...evidence }));
  } finally {
    await client.close();
  }
}

try {
  if (process.argv.length === 3 && process.argv[2] === "--local") {
    await usingCompiledServer(async (base) => {
      for (const era of [legacy, modern]) await smoke(base, base, era);
    });
  } else if (process.argv.length === 2) {
    const mcpBase = target(process.env.MCP_URL, "/mcp");
    const apiBase = process.env.MCP_API_BASE_URL
      ? target(process.env.MCP_API_BASE_URL, "/")
      : mcpBase;
    const era = process.env.MCP_SMOKE_PROTOCOL ?? modern;
    if (era !== modern && era !== legacy) throw new Error("Unsupported smoke protocol");
    await smoke(mcpBase, apiBase, era, process.env.MCP_EVAL_TOKEN);
  } else {
    throw new Error("Invalid smoke options");
  }
} catch {
  console.error(
    "MCP smoke failed. Check the explicit endpoint, evaluation identity, and server readiness.",
  );
  process.exitCode = 1;
}
