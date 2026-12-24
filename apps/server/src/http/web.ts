import { existsSync } from "node:fs";
import { resolve } from "node:path";
import express, { type Express } from "express";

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
        `connect-src 'self'${authSource ? ` ${authSource}` : ""}`,
        "img-src 'self' data:",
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
  app.get(
    [
      "/",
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
