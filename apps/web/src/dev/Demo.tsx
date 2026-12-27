import { useEffect, useMemo, useState } from "react";
import type { Candidate, TwiggyTransport } from "@twiggy/contracts";
import {
  address,
  now as fixtureNow,
  placed,
  profile,
  scenarios,
} from "@twiggy/contracts/fixtures";
import { AppShell } from "../app/AppShell";
import { GenieApp } from "../app/GenieApp";
import {
  Alert,
  BagIcon,
  Badge,
  Button,
  Card,
  Dialog,
  Divider,
  EmptyState,
  ErrorState,
  Input,
  LoadingState,
  SectionHeading,
} from "../components";
import { createPlayback } from "./playback";
import { createDeferredRaceTransport } from "./raceHarness";
import {
  DEV_SCENARIO_OPTIONS,
  deterministicIdFactory,
  r2Scenarios,
  type DevScenarioId,
} from "./r2Scenarios";
import {
  R3_RESTORE_CONVERSATION_ID,
  R3_SCENARIO_OPTIONS,
  r3Scenarios,
  type R3ScenarioId,
} from "./r3Scenarios";
import { R4_SCENARIO_OPTIONS, r4Scenarios, type R4ScenarioId } from "./r4Scenarios";
import { R5_SCENARIO_OPTIONS, r5Scenarios, type R5ScenarioId } from "./r5Scenarios";
import {
  R6_RESTORE_CONVERSATION_ID,
  R6_SCENARIO_OPTIONS,
  r6Scenarios,
  type R6ScenarioId,
} from "./r6Scenarios";

type AllDevScenarioId =
  | DevScenarioId
  | R3ScenarioId
  | R4ScenarioId
  | R5ScenarioId
  | R6ScenarioId
  | "race-isolation";

function isR3Scenario(id: string | null): id is R3ScenarioId {
  return id !== null && Object.hasOwn(r3Scenarios, id);
}

function isR4Scenario(id: string | null): id is R4ScenarioId {
  return id !== null && Object.hasOwn(r4Scenarios, id);
}

function isR5Scenario(id: string | null): id is R5ScenarioId {
  return id !== null && Object.hasOwn(r5Scenarios, id);
}

function isR6Scenario(id: string | null): id is R6ScenarioId {
  return id !== null && Object.hasOwn(r6Scenarios, id);
}

function getScenarioPath(id: AllDevScenarioId) {
  switch (id) {
    case "r5-orders":
    case "r6-long-content":
      return "/orders" as const;
    case "r6-checkout-restore":
      return `/chat/${R6_RESTORE_CONVERSATION_ID}` as const;
    case "r5-gap-recovery":
    case "r5-cancel":
    case "r5-cancel-decline":
    case "r5-cancel-other-order":
    case "r5-too-late":
      return `/orders/${placed.id}` as const;
    case "r5-mcp":
    case "r5-mcp-expired-error":
      return "/settings/mcp" as const;
    case "reset":
      return "/reset" as const;
    case "profile-edit":
    case "stale-conflict":
      return "/profile" as const;
    case "r3-restore":
      return `/chat/${R3_RESTORE_CONVERSATION_ID}` as const;
    default:
      return "/chat" as const;
  }
}

function readInitialScenario(): AllDevScenarioId {
  if (typeof window === "undefined") return "smoke-m02";
  const param = new URLSearchParams(window.location.search).get("devScenario");
  if (
    param === "m01" ||
    param === "profile-edit" ||
    param === "stale-conflict" ||
    param === "reset" ||
    param === "isolation" ||
    param === "race-isolation"
  ) {
    return param;
  }
  if (
    isR3Scenario(param) ||
    isR4Scenario(param) ||
    isR5Scenario(param) ||
    isR6Scenario(param)
  ) {
    return param;
  }
  return "smoke-m02";
}

function withStreamDelay(transport: TwiggyTransport, delayMs: number): TwiggyTransport {
  if (delayMs <= 0) return transport;
  return {
    ...transport,
    async *turn(input, signal) {
      for await (const frame of transport.turn(input, signal)) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        if (signal?.aborted) throw { kind: "aborted" };
        yield frame;
      }
    },
  };
}

function SmokeM02View() {
  const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState<Candidate>();
  const [message, setMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);

  async function play() {
    setBusy(true);
    setChoice(undefined);
    setMessage("");
    setErrorMessage("");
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
      setErrorMessage("Sample unavailable.");
    } finally {
      setBusy(false);
    }
  }

  const cartPanel = (
    <Card as="section" tone="elevated" aria-label="Cart summary panel">
      <SectionHeading
        title="Your cart"
        subtitle={`Budget cap ₹${profile.budget} · ${address.city}`}
        action={<Badge tone="neutral">0 items</Badge>}
      />
      <Divider />
      <EmptyState
        icon={<BagIcon size={22} />}
        title="No dishes in your cart yet"
        description="Cart editing, live totals, and checkout review will connect here in R4. No orders can be placed in R1."
      />
      <Divider />
      <div className="flex items-center justify-between text-sm">
        <span className="text-[var(--color-ink-muted)]">Estimated total</span>
        <span className="tabular-price font-semibold text-[var(--color-ink)]">₹0</span>
      </div>
    </Card>
  );

  return (
    <AppShell
      activeRoute="chat"
      locationLabel={address.city}
      locationDetail={address.label}
      modeBadge="Development mock"
      cartSummary={{ itemCount: 0, totalLabel: "₹0" }}
      cartPanel={cartPanel}
    >
      <div className="flex flex-col gap-6">
        <header className="border-b border-[var(--color-border)] pb-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="teal">Vegetarian</Badge>
            <Badge tone="saffron">No peanuts</Badge>
            <Badge tone="neutral">Budget ₹{profile.budget}</Badge>
          </div>
          <h1 className="mt-3 text-2xl font-bold leading-tight text-[var(--color-ink)] sm:text-3xl">
            Twiggy Genie
          </h1>
          <p className="mt-1.5 max-w-2xl text-[0.9375rem] leading-relaxed text-[var(--color-ink-secondary)]">
            Ask for dishes that fit your diet, allergens, and budget. Every cart edit and order
            stays under your explicit approval.
          </p>
        </header>

        <Card as="section" aria-labelledby="genie-workspace-heading">
          <SectionHeading
            title="Genie recommendation preview"
            subtitle="Plays fixture M02 through TwiggyTransport without a backend or credentials."
          />
          <div id="genie-workspace-heading" className="sr-only">
            Genie recommendation preview
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button
              variant="primary"
              onClick={play}
              loading={busy}
              loadingLabel="Asking Genie…"
            >
              Suggest a vegetarian dish
            </Button>
            <Button variant="secondary" onClick={() => setDialogOpen(true)}>
              Inspect dialog focus
            </Button>
          </div>

          <section aria-live="polite" className="mt-5">
            {busy && !message && (
              <LoadingState label="Streaming scripted recommendation…" lines={2} />
            )}

            {errorMessage && (
              <ErrorState title="Recommendation unavailable" description={errorMessage} />
            )}

            {message && (
              <p className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2.5 text-[0.9375rem] text-[var(--color-ink)]">
                {message}
              </p>
            )}

            {choice && (
              <article className="mt-4 rounded-[var(--radius-lg)] border border-[var(--color-teal-border)] bg-[var(--color-surface-elevated)] p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium text-[var(--color-teal)]">
                    {choice.restaurant.name} · {choice.restaurant.cuisine}
                  </p>
                  <Badge tone="success">Eligible</Badge>
                </div>
                <h2 className="mt-2 break-words text-xl font-bold text-[var(--color-ink)]">
                  {choice.dish.name}
                </h2>
                <p className="tabular-price mt-1.5 text-[0.9375rem] font-medium text-[var(--color-ink-secondary)]">
                  ₹{choice.dish.pricePaise / 100} · {choice.dish.etaMinutes} min · Vegetarian
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Badge tone="neutral">Spice {choice.dish.spiceLevel}/5</Badge>
                  <Badge tone="teal">
                    {choice.dish.allergens.length === 0
                      ? "No listed allergens"
                      : `Allergens: ${choice.dish.allergens.join(", ")}`}
                  </Badge>
                </div>
              </article>
            )}
          </section>
        </Card>

        <Card as="section" tone="paper" aria-label="Development UI state patterns">
          <SectionHeading
            title="Design system states"
            subtitle="Development-only R1 presentation patterns for upcoming phases."
            action={<Badge tone="neutral">R1 patterns</Badge>}
          />
          <Divider />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Alert tone="info" title="Informational">
              Live chat streaming and tool traces arrive in R3.
            </Alert>
            <Alert tone="success" title="Success">
              Dietary and allergen checks match your saved profile.
            </Alert>
            <Alert tone="warning" title="Attention">
              Changing your delivery address invalidates active previews.
            </Alert>
            <Alert tone="error" title="Error">
              Conflict or network errors never place an unconfirmed order.
            </Alert>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Sample delivery note (disabled in R1)"
              placeholder="Interactive forms arrive in R2"
              hint="Demonstrates semantic label association and disabled styling."
              disabled
            />
            <div className="flex flex-col justify-end gap-2">
              <span className="text-[0.8125rem] font-semibold text-[var(--color-ink)]">
                Button variants
              </span>
              {(["primary", "secondary", "ghost", "destructive"] as const).map((variant) => (
                <fieldset key={variant} aria-label={variant} className="flex flex-wrap gap-2">
                  <Button variant={variant}>Enabled</Button>
                  <Button variant={variant} disabled>Disabled</Button>
                  <Button variant={variant} loading loadingLabel="Working">Submit</Button>
                </fieldset>
              ))}
            </div>
          </div>
        </Card>
      </div>

      <Dialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title="Accessible dialog foundation"
        description="Demonstrates R1 focus trapping, Escape dismissal, and focus restoration for future checkout and cancellation reviews."
        footer={
          <Button variant="primary" size="sm" onClick={() => setDialogOpen(false)}>
            Close dialog
          </Button>
        }
      >
        <p className="text-sm leading-relaxed text-[var(--color-ink-secondary)]">
          Press Tab to cycle focus inside this dialog, or press Escape to close it and return focus
          to the triggering button.
        </p>
      </Dialog>
    </AppShell>
  );
}

function RaceIsolationHarness() {
  const [mounted, setMounted] = useState(true);
  const harness = useMemo(
    () =>
      createDeferredRaceTransport({
        onUnmountRequest: () => setMounted(false),
        onRemountRequest: () => setMounted(true),
      }),
    [],
  );

  useEffect(() => {
    window.__twiggyRace = harness.controller;
    return () => {
      if (window.__twiggyRace === harness.controller) {
        delete window.__twiggyRace;
      }
    };
  }, [harness]);

  if (!mounted) {
    return <main data-testid="race-unmounted">Provider unmounted</main>;
  }

  return (
    <GenieApp
      transport={harness.transport}
      modeBadge="Development mock"
      syncHistory={true}
      now={() => fixtureNow}
    />
  );
}

// Development-only mock harness. Excluded from production bundle by Vite plugin.
export function Demo() {
  const [scenario, setScenario] = useState<AllDevScenarioId>(readInitialScenario);
  const [runNonce, setRunNonce] = useState(0);
  const [slowStream, setSlowStream] = useState(false);

  const activeTransport = useMemo(() => {
    if (scenario === "smoke-m02" || scenario === "race-isolation") return null;
    void runNonce;
    const base = isR6Scenario(scenario)
      ? createPlayback(r6Scenarios[scenario])
      : isR5Scenario(scenario)
        ? createPlayback(r5Scenarios[scenario])
        : isR4Scenario(scenario)
          ? createPlayback(r4Scenarios[scenario])
          : isR3Scenario(scenario)
            ? createPlayback(r3Scenarios[scenario])
            : createPlayback(r2Scenarios[scenario]);
    return slowStream ? withStreamDelay(base, 350) : base;
  }, [scenario, runNonce, slowStream]);

  const activeCreateId = useMemo(() => {
    if (
      scenario === "smoke-m02" ||
      scenario === "race-isolation" ||
      isR3Scenario(scenario) ||
      isR4Scenario(scenario) ||
      isR5Scenario(scenario) ||
      isR6Scenario(scenario)
    ) {
      return undefined;
    }
    void runNonce;
    return deterministicIdFactory(scenario);
  }, [scenario, runNonce]);

  const chatMeta = isR4Scenario(scenario)
    ? R4_SCENARIO_OPTIONS.find((option) => option.id === scenario)
    : isR3Scenario(scenario)
      ? R3_SCENARIO_OPTIONS.find((option) => option.id === scenario)
      : undefined;

  if (scenario === "race-isolation") {
    return <RaceIsolationHarness />;
  }

  function selectScenario(next: AllDevScenarioId) {
    setScenario(next);
    setRunNonce((n) => n + 1);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (next === "smoke-m02") {
        url.searchParams.delete("devScenario");
        url.pathname = "/";
      } else {
        url.searchParams.set("devScenario", next);
        url.pathname = getScenarioPath(next);
      }
      window.history.replaceState(null, "", url.toString());
    }
  }

  return (
    <div>
      <section
        aria-label="Development scenario selector"
        className="border-b border-[var(--color-saffron-border)] bg-[var(--color-saffron-soft)] px-3 py-2 text-xs text-[var(--color-saffron-ink)]"
      >
        <div className="mx-auto flex max-w-[var(--shell-max-width)] flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
            <span className="font-bold tracking-wide uppercase">Dev-only scenario</span>
            <label htmlFor="dev-scenario-select" className="sr-only">
              Select scenario
            </label>
            <select
              id="dev-scenario-select"
              value={scenario}
              onChange={(e) => selectScenario(e.target.value as AllDevScenarioId)}
              className="min-h-8 min-w-0 max-w-full rounded-[var(--radius-sm)] border border-[var(--color-saffron-border)] bg-[var(--color-surface-elevated)] px-2 py-1 text-xs font-semibold text-[var(--color-ink)]"
            >
              {DEV_SCENARIO_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
              {R3_SCENARIO_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
              {R4_SCENARIO_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
              {R5_SCENARIO_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
              {R6_SCENARIO_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            {(isR3Scenario(scenario) ||
              isR4Scenario(scenario) ||
              isR5Scenario(scenario) ||
              isR6Scenario(scenario)) && (
              <label className="inline-flex items-center gap-1.5 font-semibold">
                <input
                  type="checkbox"
                  checked={slowStream}
                  onChange={(e) => setSlowStream(e.target.checked)}
                />
                <span>Slow stream (350ms)</span>
              </label>
            )}
          </div>
          {scenario !== "smoke-m02" && (
            <button
              type="button"
              onClick={() => setRunNonce((n) => n + 1)}
              className="cursor-pointer rounded-[var(--radius-sm)] border border-[var(--color-saffron-border)] bg-[var(--color-surface-elevated)] px-2.5 py-1 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-surface)]"
            >
              Restart script
            </button>
          )}
        </div>
      </section>

      {scenario === "smoke-m02" || !activeTransport ? (
        <SmokeM02View />
      ) : (
        <GenieApp
          key={`${scenario}-${runNonce}`}
          transport={activeTransport}
          {...(activeCreateId ? { createId: activeCreateId } : {})}
          {...(chatMeta ? { chatExamples: chatMeta.examples } : {})}
          now={() => fixtureNow}
          modeBadge="Development mock"
          initialPath={getScenarioPath(scenario)}
          syncHistory={true}
        />
      )}
    </div>
  );
}
