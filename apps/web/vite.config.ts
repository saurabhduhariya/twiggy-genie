import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";

const domain = process.env.REPLIT_DEV_DOMAIN;
export default defineConfig({
  plugins: [
    react(),
    tailwind(),
    {
      name: "forbid-production-fixtures",
      apply: "build",
      generateBundle(_, bundle) {
        for (const output of Object.values(bundle)) {
          if (output.type !== "chunk") continue;
          for (const path of Object.keys(output.modules)) {
            if (/\/(?:src\/dev|src\/fixtures|apps\/server)\//.test(path.replaceAll("\\", "/")))
              this.error(`Forbidden production module: ${path}`);
          }
        }
      },
    },
  ],
  server: {
    host: domain ? "0.0.0.0" : "127.0.0.1",
    allowedHosts: domain ? [domain] : [],
    proxy: { "/api": "http://127.0.0.1:3000" },
  },
});
