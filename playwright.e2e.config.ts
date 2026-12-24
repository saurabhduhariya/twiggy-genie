import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  timeout: 90000,
  use: {
    baseURL: "http://127.0.0.1:3201",
  },
  webServer: {
    command: "node --env-file-if-exists=.env.db tests/e2e/server.ts",
    url: "http://127.0.0.1:3201/readyz",
    timeout: 45000,
    reuseExistingServer: false,
    gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
  },
});
