import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import express, { type Express } from "express";

const heroImagePreloads = [
  '<link rel="preload" as="image" href="/landing/masala-dosa-small.webp" media="(width <= 700px)" fetchpriority="high">',
  '<link rel="preload" as="image" href="/landing/masala-dosa.webp" media="(width > 700px)" fetchpriority="high">',
].join("\n");

// Mounted after API and MCP. Only the application's known document routes
// receive the SPA, so a mistyped API or asset cannot become an HTML success.
export function serveWeb(app: Express, directory: string, authUrl?: string) {
  const index = resolve(directory, "index.html");
  if (!existsSync(index)) return;
  const authSource = authUrl ? new URL(authUrl).origin : "";
  if (authSource && !/^https?:\/\/[^\s;]+$/.test(authSource))
    throw new Error("Invalid browser Auth origin");
  app.use((_req, res, next) => {
    res.set({
      "Content-Security-Policy": [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self'",
        `connect-src 'self'${authSource ? ` ${authSource}` : ""} https://photon.komoot.io/reverse`,
        "img-src 'self' data: https://tile.openstreetmap.org",
        "base-uri 'none'",
        "frame-ancestors 'none'",
        "form-action 'self'",
      ].join("; "),
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    });
    next();
  });
  app.use(express.static(directory, { index: false, redirect: false, dotfiles: "ignore" }));
  app.get("/", async (_req, res) => {
    const html = await readFile(index, "utf8");
    res.set("Cache-Control", "no-store").type("html")
      .send(html.replace("</head>", `${heroImagePreloads}\n</head>`));
  });
  app.get(
    [
      "/login",
      "/signup",
      "/verify",
      "/reset",
      "/setup",
      "/profile",
      "/chat",
      "/orders",
      "/settings/mcp",
      "/chat/:id",
      "/orders/:id",
    ],
    (_req, res) => res.set("Cache-Control", "no-store").sendFile(index),
  );
}
