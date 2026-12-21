/// <reference types="vite/client" />
import { createRoot } from "react-dom/client";
import "./style.css";

const el = document.getElementById("root");
if (!el) throw new Error("Missing root");
const root = createRoot(el);
if (import.meta.env.DEV && import.meta.env.MODE === "mock") {
  import("./dev/Demo").then(({ Demo }) => root.render(<Demo />));
} else {
  root.render(
    <main>
      <h1>Twiggy Genie</h1>
      <p role="alert">Service unavailable. The live connection is not configured.</p>
    </main>,
  );
}
