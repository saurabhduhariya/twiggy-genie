import { useState } from "react";
import type { Candidate, TwiggyTransport } from "@twiggy/contracts";
import { scenarios } from "@twiggy/contracts/fixtures";
import { createPlayback } from "./playback";

// C01 smoke consumer. No writes or approvals on mount.
export function Demo() {
  const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState<Candidate>();
  const [message, setMessage] = useState("");
  async function play() {
    setBusy(true);
    setChoice(undefined);
    setMessage("");
    const client: TwiggyTransport = createPlayback(scenarios.M02);
    try {
      for await (const frame of client.turn({
        requestId: crypto.randomUUID(),
        text: "Suggest a vegetarian dish",
      })) {
        if (frame.type === "delta") setMessage((prev) => prev + frame.payload.text);
        if (frame.type === "done" && frame.payload.prompt?.kind === "recommend")
          setChoice(frame.payload.prompt.candidates[0]);
      }
    } catch {
      setMessage("Sample unavailable.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main>
      <div className="mb-6 flex items-center justify-between gap-2 border-b border-teal-900/20 pb-4 text-xs font-bold tracking-wider uppercase">
        <span>Bengaluru</span>
        <span className="rounded bg-amber-100 px-3 py-1 text-amber-950">Development mock</span>
      </div>
      <h1>Twiggy Genie</h1>
      <button type="button" onClick={play} disabled={busy}>
        Suggest a vegetarian dish
      </button>
      <section aria-live="polite" className="mt-8">
        <p>{message}</p>
        {choice && (
          <article className="mt-4 rounded-xl border border-teal-900/20 bg-white p-5">
            <p className="text-sm text-teal-800">
              {choice.restaurant.name} · {choice.restaurant.cuisine}
            </p>
            <h2 className="my-2 text-xl font-bold">{choice.dish.name}</h2>
            <p>
              ₹{choice.dish.pricePaise / 100} · {choice.dish.etaMinutes} min · Vegetarian
            </p>
          </article>
        )}
      </section>
    </main>
  );
}
