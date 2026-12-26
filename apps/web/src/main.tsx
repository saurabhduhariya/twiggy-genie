/// <reference types="vite/client" />
import { createRoot } from "react-dom/client";
import { LandingPage } from "./landing/LandingPage";
import type { PublicAuthConfig } from "./transport/auth";
import { BrandWordmark } from "./components/BrandWordmark";
import "./style.css";

declare const __TWIGGY_PUBLIC_AUTH__: PublicAuthConfig | null;

const el = document.getElementById("root");
if (!el) throw new Error("Missing root");
const root = createRoot(el);
const isHome = window.location.pathname === "/";
const publicAuth = __TWIGGY_PUBLIC_AUTH__;

if (
  import.meta.env.DEV &&
  import.meta.env.MODE === "mock" &&
  (!isHome || new URLSearchParams(window.location.search).has("devScenario"))
) {
  import("./dev/Demo").then(({ Demo }) => root.render(<Demo />));
} else if (isHome) {
  root.render(<LandingPage />);
} else if (publicAuth) {
  Promise.all([import("./app/GenieApp"), import("./transport/real")]).then(
    ([{ GenieApp }, { createRealTransport }]) =>
      root.render(<GenieApp transport={createRealTransport(publicAuth)} />),
  );
} else {
  root.render(
    <main className="mx-auto my-[12vh] max-w-xl px-5">
      <div className="mb-6">
        <BrandWordmark />
      </div>
      <div className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface-elevated)] p-6 shadow-[var(--shadow-card)]">
        <h1 className="text-2xl font-bold text-[var(--color-ink)]">Twiggy Genie</h1>
        <p
          role="alert"
          className="mt-4 rounded-[var(--radius-md)] border border-[var(--color-error-border)] bg-[var(--color-error-soft)] px-4 py-3 text-sm font-medium text-[var(--color-error)]"
        >
          Service unavailable. The live connection is not configured.
        </p>
      </div>
    </main>,
  );
}
