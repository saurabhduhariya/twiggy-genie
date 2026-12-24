import { Client, StreamableHTTPClientTransport } from "../../apps/server/src/checks/mcp-client.ts";
import type { CallToolResult, FetchLike } from "../../apps/server/src/checks/mcp-client.ts";
import { mcp } from "../../apps/server/src/http/contracts.ts";

export const modern = "2026-07-28";
export const legacy = "2025-11-25";

export async function connect(base: string, token: string, era: string, fetcher?: FetchLike) {
  const client = new Client(
    { name: "twiggy-verification", version: "1.0.0" },
    {
      versionNegotiation: { mode: era === modern ? { pin: modern } : "legacy" },
    },
  );
  const transport = new StreamableHTTPClientTransport(new URL("/mcp", base), {
    ...(fetcher ? { fetch: fetcher } : {}),
    requestInit: { headers: { Authorization: `Bearer ${token}` }, redirect: "error" },
    reconnectionOptions: {
      maxRetries: 0,
      initialReconnectionDelay: 100,
      maxReconnectionDelay: 100,
      reconnectionDelayGrowFactor: 1,
    },
  });
  try {
    await client.connect(transport);
    if (client.getNegotiatedProtocolVersion() !== era || transport.sessionId)
      throw new Error("Unexpected MCP protocol or session");
    return client;
  } catch (error) {
    await client.close();
    throw error;
  }
}

export async function mint(base: string, profile: Record<string, unknown> = {}) {
  const response = await rest(base, undefined, "/eval/token", "POST", {
    city: "Bengaluru",
    diet: "veg",
    allergens: [],
    budget: 3000,
    ...profile,
  });
  if (response.status !== 200) throw new Error(`Evaluation mint failed (${response.status})`);
  const { token } = await response.json();
  if (typeof token !== "string" || !/^twig_eval_[A-Za-z0-9_-]{43}$/.test(token))
    throw new Error("Invalid evaluation mint response");
  return token;
}

export function rest(
  base: string,
  token: string | undefined,
  path: string,
  method = "GET",
  body?: unknown,
) {
  return fetch(new URL(`/api${path}`, base), {
    method,
    redirect: "error",
    signal: AbortSignal.timeout(5000),
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

export type ToolName = keyof typeof mcp.mcpOutputs;
export function logical<Name extends ToolName>(name: Name, result: CallToolResult) {
  const text = result.content[0];
  if (result.content.length !== 1 || text?.type !== "text")
    throw new Error("Missing JSON text result");
  const parsed = mcp.mcpOutputs[name].parse(JSON.parse(text.text));
  const structured = result.structuredContent;
  const normalized =
    structured && typeof structured === "object" && "result" in structured
      ? structured.result
      : structured;
  if (
    JSON.stringify(parsed) !== JSON.stringify(mcp.mcpOutputs[name].parse(normalized)) ||
    Boolean(result.isError) === parsed.ok
  )
    throw new Error("MCP result representations disagree");
  return parsed as ReturnType<(typeof mcp.mcpOutputs)[Name]["parse"]>;
}
