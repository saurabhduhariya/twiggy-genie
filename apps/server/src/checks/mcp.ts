import { randomUUID } from "node:crypto";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { createMcpExpressApp } from "@modelcontextprotocol/express";
import { NodeStreamableHTTPServerTransport } from "@modelcontextprotocol/node";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

const implementation = { name: "twiggy-compatibility-probe", version: "1.0.0" };
const server = new McpServer(implementation);
const client = new Client(implementation);
const serverTransport = new NodeStreamableHTTPServerTransport({ sessionIdGenerator: randomUUID });
const clientTransport = new StreamableHTTPClientTransport(new URL("http://127.0.0.1:3101/mcp"));
const expressApp = createMcpExpressApp();
if (!z.string().safeParse(implementation.name).success || typeof expressApp.listen !== "function") {
  throw new Error("SDK compatibility probe failed");
}
// Connect the server object to its transport, without listening or making a client request.
await server.connect(serverTransport);
await server.close();
await clientTransport.close();
await client.close();
console.log("Official MCP server, client, Node Streamable HTTP and Express constructors passed");
