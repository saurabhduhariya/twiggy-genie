import type { Grant, TwiggyTransport } from "@twiggy/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "../auth/SessionContext";
import { Dialog } from "../components";
import { formatTimestamp } from "../orders/OrderTrackingTimeline";
import { isAbortedError, normalizeError } from "../auth/errors";

type IssuedGrant = Awaited<ReturnType<TwiggyTransport["issueGrant"]>>;

export type McpSettingsScreenProps = {
  now?: () => number;
};

function getConfiguredMcpEndpoint(): string {
  if (typeof window !== "undefined" && window.location?.origin) {
    return `${window.location.origin}/mcp`;
  }
  return "/mcp";
}

export function McpSettingsScreen({ now = Date.now }: McpSettingsScreenProps) {
  const { transport, sessionGeneration } = useSession();

  const [grants, setGrants] = useState<Grant[]>([]);
  const [loading, setLoading] = useState(true);
  const [issuing, setIssuing] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [pendingRevoke, setPendingRevoke] = useState<Grant | null>(null);
  // One-time token is strictly component-local React state; cleared on dismiss, unmount, or session switch.
  const [issuedSecret, setIssuedSecret] = useState<IssuedGrant | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<"endpoint" | "token" | null>(null);
  const [issueNeedsReconciliation, setIssueNeedsReconciliation] = useState(false);

  const mountedRef = useRef(true);
  const generationRef = useRef(sessionGeneration);
  generationRef.current = sessionGeneration;
  const loadOpRef = useRef(0);
  const issueOpRef = useRef(0);
  const revokeOpRef = useRef(0);
  const issueInFlightRef = useRef<number | null>(null);
  const revokeInFlightRef = useRef<number | null>(null);
  const issueNeedsReconciliationRef = useRef(false);
  const endpointInputRef = useRef<HTMLInputElement>(null);
  const tokenInputRef = useRef<HTMLInputElement>(null);

  const mcpEndpoint = getConfiguredMcpEndpoint();

  const loadGrants = useCallback(async (): Promise<boolean> => {
    const opId = ++loadOpRef.current;
    const startGen = generationRef.current;
    const reconciliationRequiredAtStart = issueNeedsReconciliationRef.current;
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await transport.grants();
      if (!mountedRef.current || loadOpRef.current !== opId || generationRef.current !== startGen) {
        return false;
      }
      setGrants(res.tokens);
      if (reconciliationRequiredAtStart) {
        issueNeedsReconciliationRef.current = false;
        setIssueNeedsReconciliation(false);
      }
      return true;
    } catch (err) {
      if (
        !mountedRef.current ||
        loadOpRef.current !== opId ||
        generationRef.current !== startGen ||
        isAbortedError(err)
      ) {
        return false;
      }
      setErrorMessage(normalizeError(err).message);
      return false;
    } finally {
      if (mountedRef.current && loadOpRef.current === opId && generationRef.current === startGen) {
        setLoading(false);
      }
    }
  }, [transport]);

  useEffect(() => {
    generationRef.current = sessionGeneration;
    mountedRef.current = true;
    // Immediately clear any one-time token on mount or session generation switch.
    setIssuedSecret(null);
    setPendingRevoke(null);
    setStatusMessage(null);
    setErrorMessage(null);
    setCopiedKey(null);
    issueNeedsReconciliationRef.current = false;
    setIssueNeedsReconciliation(false);
    void loadGrants();

    return () => {
      mountedRef.current = false;
      loadOpRef.current += 1;
      issueOpRef.current += 1;
      revokeOpRef.current += 1;
      issueInFlightRef.current = null;
      revokeInFlightRef.current = null;
      // Clear secret state on unmount / route departure.
      setIssuedSecret(null);
    };
  }, [loadGrants, sessionGeneration]);

  async function handleCopy(kind: "endpoint" | "token", value: string) {
    setCopiedKey(null);
    const startGen = generationRef.current;
    const target = kind === "endpoint" ? endpointInputRef.current : tokenInputRef.current;
    const selectForManualCopy = () => {
      target?.focus();
      target?.select();
      setStatusMessage(
        "Clipboard access is unavailable. The value is selected; press Ctrl+C or Command+C to copy it manually.",
      );
    };

    if (kind === "token" && issuedSecret && Date.parse(issuedSecret.expiresAt) <= now()) {
      setIssuedSecret(null);
      setStatusMessage("This grant has expired. Its one-time token is no longer available.");
      return;
    }

    if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
      selectForManualCopy();
      return;
    }

    try {
      await navigator.clipboard.writeText(value);
      if (!mountedRef.current || generationRef.current !== startGen) return;
      setCopiedKey(kind);
      setStatusMessage(
        kind === "endpoint"
          ? "Copied MCP endpoint URL to clipboard."
          : "Copied one-time bearer token to clipboard.",
      );
    } catch {
      if (!mountedRef.current || generationRef.current !== startGen) return;
      selectForManualCopy();
    }
  }

  async function handleIssueGrant() {
    if (
      issueInFlightRef.current !== null ||
      issuing ||
      loading ||
      issueNeedsReconciliationRef.current
    ) return;
    const opId = ++issueOpRef.current;
    issueInFlightRef.current = opId;
    const startGen = generationRef.current;
    setIssuing(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      // Never auto-retry grant issuance after failure!
      const issued = await transport.issueGrant();
      if (!mountedRef.current || issueOpRef.current !== opId || generationRef.current !== startGen) {
        return;
      }
      setIssuedSecret(issued);
      setStatusMessage(
        "New MCP access grant created. Copy this token now — it will not be shown again.",
      );
      await loadGrants();
    } catch (err) {
      if (
        !mountedRef.current ||
        issueOpRef.current !== opId ||
        generationRef.current !== startGen ||
        isAbortedError(err)
      ) {
        return;
      }
      setErrorMessage(
        `${normalizeError(err).message} The result may be uncertain. Reload grants before creating another; no retry was sent.`,
      );
      issueNeedsReconciliationRef.current = true;
      setIssueNeedsReconciliation(true);
    } finally {
      if (issueInFlightRef.current === opId) {
        issueInFlightRef.current = null;
      }
      if (mountedRef.current && issueOpRef.current === opId && generationRef.current === startGen) {
        setIssuing(false);
      }
    }
  }

  async function handleConfirmRevoke() {
    if (!pendingRevoke || revokeInFlightRef.current !== null) return;
    const opId = ++revokeOpRef.current;
    revokeInFlightRef.current = opId;
    const target = pendingRevoke;
    const startGen = generationRef.current;
    setRevokingId(target.id);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      await transport.revokeGrant(target.id);
      if (!mountedRef.current || generationRef.current !== startGen) return;
      setIssuedSecret((current) => (current?.id === target.id ? null : current));
      setPendingRevoke(null);
      setStatusMessage(`Revoked MCP grant ${target.id.slice(0, 8)}.`);
      await loadGrants();
    } catch (err) {
      if (!mountedRef.current || generationRef.current !== startGen || isAbortedError(err)) {
        return;
      }
      setErrorMessage(`${normalizeError(err).message} Reload grants to verify the current status.`);
      setPendingRevoke(null);
    } finally {
      if (revokeInFlightRef.current === opId) {
        revokeInFlightRef.current = null;
      }
      if (mountedRef.current && generationRef.current === startGen) {
        setRevokingId(null);
      }
    }
  }

  useEffect(() => {
    if (!issuedSecret) return;
    const expiresAt = Date.parse(issuedSecret.expiresAt);
    const remainingMs = expiresAt - now();
    if (!Number.isFinite(expiresAt) || remainingMs <= 0) {
      setIssuedSecret(null);
      setStatusMessage("This grant has expired. Its one-time token is no longer available.");
      return;
    }
    const timer = setTimeout(() => {
      setIssuedSecret((current) => (current?.id === issuedSecret.id ? null : current));
      setStatusMessage("This grant has expired. Its one-time token is no longer available.");
    }, Math.min(remainingMs, 2_147_000_000));
    return () => clearTimeout(timer);
  }, [issuedSecret, now]);

  const nowMs = now();

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-serif text-2xl font-bold text-ink">MCP access</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Connect external Model Context Protocol (MCP) clients to your Twiggy Genie account using
          scoped bearer tokens. The browser never calls MCP directly and never uses MCP grants for
          browser sign-in.
        </p>
      </div>

      {/* Live region for status / copy announcements */}
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {statusMessage ?? ""}
      </div>

      {/* Configured MCP Endpoint & Connection Instructions */}
      <section
        aria-label="MCP endpoint configuration"
        className="rounded-xl border border-line bg-surface p-4 shadow-sm"
      >
        <h2 className="font-serif text-base font-semibold text-ink">Configured MCP endpoint</h2>
        <p className="mt-1 text-xs text-ink-soft">
          Provide the documented <span className="font-mono text-ink">/mcp</span> endpoint and a
          personal bearer token in the{" "}
          <span className="font-mono text-ink">Authorization: Bearer &lt;token&gt;</span> header of
          your external MCP client. Treat bearer tokens like passwords and revoke any token you no
          longer use.
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            ref={endpointInputRef}
            type="text"
            aria-label="MCP endpoint URL"
            readOnly
            value={mcpEndpoint}
            onFocus={(event) => event.currentTarget.select()}
            className="min-w-0 flex-1 rounded-lg border border-line bg-paper-alt px-3 py-2 font-mono text-xs text-ink"
          />
          <button
            type="button"
            onClick={() => void handleCopy("endpoint", mcpEndpoint)}
            className="shrink-0 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink transition hover:bg-paper-alt"
          >
            {copiedKey === "endpoint" ? "Copied endpoint" : "Copy endpoint"}
          </button>
        </div>

        <ol className="mt-3 list-inside list-decimal space-y-1 text-xs text-ink-soft">
          <li>Create an MCP access grant below and copy the one-time bearer token immediately.</li>
          <li>Configure your MCP client with the endpoint URL above and bearer authentication.</li>
          <li>Revoke the grant from this page at any time to disconnect the external client.</li>
        </ol>
      </section>

      {statusMessage ? (
        <p
          role="status"
          className="rounded-xl border border-accent/30 bg-accent-soft px-4 py-3 text-xs font-medium text-accent"
        >
          {statusMessage}
        </p>
      ) : null}

      {errorMessage ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-xs text-danger"
        >
          <span>{errorMessage}</span>
          <button
            type="button"
            onClick={() => void loadGrants()}
            className="rounded border border-danger/40 bg-surface px-2.5 py-1 font-semibold text-danger hover:bg-danger-soft"
          >
            Reload grants
          </button>
        </div>
      ) : null}

      {/* One-time newly issued token banner */}
      {issuedSecret && Date.parse(issuedSecret.expiresAt) > nowMs ? (
        <section
          aria-label="New MCP access token"
          className="rounded-xl border-2 border-accent bg-accent-soft/60 p-4 shadow-sm"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-accent">
                Shown once — copy now
              </p>
              <h2 className="mt-0.5 font-serif text-base font-semibold text-ink">
                New MCP bearer token
              </h2>
              <p className="mt-0.5 text-xs text-ink-soft">
                Grant <span className="font-mono">{issuedSecret.id.slice(0, 8)}</span> · Expires{" "}
                {formatTimestamp(issuedSecret.expiresAt)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIssuedSecret(null)}
              className="rounded-lg border border-line bg-surface px-3 py-1 text-xs font-medium text-ink hover:bg-paper-alt"
            >
              Dismiss token
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input
              ref={tokenInputRef}
              type="text"
              data-testid="mcp-onetime-token"
              aria-label="One-time MCP bearer token"
              readOnly
              value={issuedSecret.token}
              onFocus={(event) => event.currentTarget.select()}
              className="min-w-0 flex-1 rounded-lg border border-accent/30 bg-surface px-3 py-2 font-mono text-xs text-ink"
            />
            <button
              type="button"
              onClick={() => void handleCopy("token", issuedSecret.token)}
              className="shrink-0 rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-white transition hover:opacity-90"
            >
              {copiedKey === "token" ? "Copied token" : "Copy token"}
            </button>
          </div>
          <p className="mt-2 text-xs text-ink-soft">
            For your security, this raw token is never saved in browser storage and disappears as
            soon as you dismiss it, leave this page, or sign out.
          </p>
        </section>
      ) : null}

      {/* Active & Expired Grants List */}
      <section
        aria-label="MCP access grants"
        className="rounded-xl border border-line bg-surface p-4 shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-serif text-base font-semibold text-ink">Personal access grants</h2>
            <p className="text-xs text-ink-soft">
              Raw secrets are never stored or retrievable after creation.
            </p>
          </div>
          <button
            type="button"
            disabled={issuing || loading || issueNeedsReconciliation}
            onClick={() => void handleIssueGrant()}
            className="rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {issuing
              ? "Creating grant…"
              : issueNeedsReconciliation
                ? "Reload grants before creating"
                : loading
                  ? "Loading grants…"
                  : "Create MCP grant"}
          </button>
        </div>

        {loading && grants.length === 0 ? (
          <p className="mt-4 text-sm text-ink-soft">Loading your MCP grants…</p>
        ) : grants.length === 0 ? (
          <p className="mt-4 rounded-lg border border-dashed border-line bg-paper-alt p-4 text-center text-xs text-ink-soft">
            No MCP grants have been created yet. Create a grant above to connect an external MCP
            client.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-line">
            {grants.map((grant) => {
              const expired = Date.parse(grant.expiresAt) <= nowMs;
              return (
                <li
                  key={grant.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-ink">
                        Grant {grant.id.slice(0, 8)}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                          expired
                            ? "border-warn/30 bg-warn-soft text-warn"
                            : "border-accent/30 bg-accent-soft text-accent"
                        }`}
                      >
                        {expired ? "Expired" : "Active"}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-ink-soft">
                      {expired ? "Expired" : "Expires"} {formatTimestamp(grant.expiresAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={revokingId !== null}
                    onClick={() => setPendingRevoke(grant)}
                    className="rounded-lg border border-danger/40 bg-danger-soft px-3 py-1.5 text-xs font-semibold text-danger transition hover:bg-danger hover:text-white disabled:opacity-50"
                  >
                    {revokingId === grant.id ? "Revoking…" : "Revoke"}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <Dialog
        open={pendingRevoke !== null}
        title="Revoke MCP access grant?"
        description="Any external MCP client using this bearer token will immediately lose access."
        onClose={() => setPendingRevoke(null)}
      >
        {pendingRevoke ? (
          <div className="space-y-4">
            <p className="text-sm text-ink">
              Grant <span className="font-mono font-semibold">{pendingRevoke.id.slice(0, 8)}</span>{" "}
              (expires {formatTimestamp(pendingRevoke.expiresAt)}) will be permanently revoked.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingRevoke(null)}
                className="rounded-lg border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:bg-paper-alt"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={revokingId !== null}
                onClick={() => void handleConfirmRevoke()}
                className="rounded-lg bg-danger px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                {revokingId !== null ? "Revoking…" : "Confirm revoke"}
              </button>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
