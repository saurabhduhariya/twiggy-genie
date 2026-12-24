import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";

const domain = process.env.REPLIT_DEV_DOMAIN;
function publicAuth(mode: string) {
  const { VITE_SUPABASE_URL: raw, VITE_SUPABASE_PUBLISHABLE_KEY: key } = loadEnv(
    mode,
    import.meta.dirname,
    "VITE_SUPABASE_",
  );
  if (!raw && !key) return null;
  try {
    const url = new URL(raw ?? "");
    const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
    if (
      url.href !== `${url.origin}/` ||
      (url.protocol !== "https:" && !(local && url.protocol === "http:"))
    )
      throw new Error();
    if (!key || !(/^sb_publishable_[A-Za-z0-9_-]+$/.test(key) || legacyAnon(key)))
      throw new Error();
    return { url: url.origin, key };
  } catch {
    throw new Error("Invalid public browser Auth configuration");
  }
}

function legacyAnon(key: string) {
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(key)) return false;
  const claims = JSON.parse(Buffer.from(key.split(".")[1] ?? "", "base64url").toString("utf8"));
  // This is a build-time check for public configuration, not user authentication.
  return claims.role === "anon";
}

export default defineConfig(({ mode }) => ({
  define: { __TWIGGY_PUBLIC_AUTH__: JSON.stringify(publicAuth(mode)) },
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
}));
