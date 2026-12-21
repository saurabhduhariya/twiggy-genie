import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/browser",
  use: { baseURL: "http://127.0.0.1:5173" },
  webServer: [
    { command: "pnpm dev:web:mock --host 127.0.0.1 --strictPort", url: "http://127.0.0.1:5173" },
    {
      command: "pnpm --filter @twiggy/web exec vite preview --host 127.0.0.1 --strictPort",
      url: "http://127.0.0.1:4173",
    },
    { command: "pnpm dev:server", env: { PORT: "3101" }, url: "http://127.0.0.1:3101/healthz" },
  ],
});
