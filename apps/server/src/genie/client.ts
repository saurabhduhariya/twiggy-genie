import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { CallToolResult, FetchLike } from "@modelcontextprotocol/client";
import { mcp } from "../http/contracts.ts";
import { HttpError } from "../http/errors.ts";
import type { DelegatedCredential } from "./credentials.ts";

export type ToolName = keyof typeof mcp.mcpInputs;
type ToolInput<K extends ToolName> = Parameters<(typeof mcp.mcpInputs)[K]["parse"]>[0];
type ToolResult<K extends ToolName> = ReturnType<(typeof mcp.mcpOutputs)[K]["parse"]>;
export type ToolData<K extends ToolName> = Extract<ToolResult<K>, { ok: true }>["data"];

export function mcpEndpoint(value: string): URL {
  const url = new URL(value);
  const local = ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname);
  if (
    (url.protocol !== "https:" && !(local && url.protocol === "http:")) ||
    url.pathname !== "/mcp" ||
    url.search ||
    url.hash ||
    url.username ||
    url.password
  )
    throw new Error("Invalid MCP_URL");
  return url;
}

export async function boundedResponse(response: Response, limit: number): Promise<Response> {
  if (!response.body) return response;
  const reader = response.body.getReader();
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > limit) throw new Error("Response exceeded size limit");
      chunks.push(chunk.value);
    }
    return new Response(Buffer.concat(chunks, size), {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
}

function parseResult<K extends ToolName>(name: K, raw: CallToolResult): ToolResult<K> {
  const text = raw.content[0];
  if (raw.content.length !== 1 || text?.type !== "text") throw new Error("Missing MCP result");
  const schema = mcp.mcpOutputs[name];
  const parsed = schema.parse(JSON.parse(text.text));
  const structured = raw.structuredContent;
  const normalized =
    structured && typeof structured === "object" && "result" in structured
      ? structured.result
      : structured;
  if (
    JSON.stringify(parsed) !== JSON.stringify(schema.parse(normalized)) ||
    Boolean(raw.isError) === parsed.ok
  )
    throw new Error("Inconsistent MCP result");
  return parsed as ToolResult<K>;
}

export class ToolThrottled extends HttpError {
  readonly delayMs: number;
  constructor(delayMs: number) {
    super(429, "RATE_LIMITED", "The tool is temporarily rate limited", true);
    this.delayMs = delayMs;
  }
}

export class ToolRejected extends HttpError {
  constructor(code: string, retryable: boolean) {
    super(409, code, "The tool rejected the request", retryable);
  }
}

export function createMcpClient(endpoint: string, fetcher: FetchLike = fetch) {
  const url = mcpEndpoint(endpoint);
  return async function invoke<K extends ToolName>(
    name: K,
    args: ToolInput<K>,
    binding: { credential: DelegatedCredential; turnId: string; callId: string; seq: number },
    deadline: AbortSignal,
  ): Promise<ToolData<K>> {
    const input = mcp.mcpInputs[name].parse(args);
    const signal = AbortSignal.any([deadline, AbortSignal.timeout(4000)]);
    const version = "2026-07-28";
    let retryAfter: number | undefined;
    const client = new Client(
      { name: "twiggy-genie-controller", version: "1.0.0" },
      { versionNegotiation: { mode: { pin: version } } },
    );
    const transport = new StreamableHTTPClientTransport(url, {
      fetch: async (resource, init) => {
        if (String(resource) !== url.href) throw new Error("Unexpected MCP endpoint");
        const response = await fetcher(resource, { ...init, signal, redirect: "error" });
        if (response.status === 429) {
          const header = response.headers.get("Retry-After");
          const time =
            header && /^\d{1,8}$/.test(header)
              ? Number(header) * 1000
              : header
                ? Date.parse(header) - Date.now()
                : Number.POSITIVE_INFINITY;
          retryAfter = Number.isFinite(time) ? Math.max(0, time) : Number.POSITIVE_INFINITY;
        }
        return boundedResponse(response, 1024 * 1024);
      },
      requestInit: {
        headers: {
          Authorization: `Bearer ${binding.credential.bearer}`,
          "X-Genie-Turn": binding.turnId,
          "X-Genie-Call": binding.callId,
          "X-Genie-Sequence": String(binding.seq),
        },
      },
      reconnectionOptions: {
        maxRetries: 0,
        initialReconnectionDelay: 100,
        maxReconnectionDelay: 100,
        reconnectionDelayGrowFactor: 1,
      },
    });
    try {
      await client.connect(transport);
      if (client.getNegotiatedProtocolVersion() !== version || transport.sessionId)
        throw new Error("Unexpected MCP negotiation");
      const result = parseResult(
        name,
        await client.callTool({ name, arguments: input }, { signal, timeout: 4000 }),
      );
      if (!result.ok) throw new ToolRejected(result.error.code, result.error.retryable);
      return result.data as ToolData<K>;
    } catch (error) {
      if (error instanceof ToolRejected) throw error;
      if (retryAfter !== undefined) throw new ToolThrottled(retryAfter);
      throw new HttpError(
        503,
        signal.aborted ? "TOOL_TIMEOUT" : "TOOL_UNAVAILABLE",
        "The tool result could not be verified",
        true,
      );
    } finally {
      await client.close();
    }
  };
}
