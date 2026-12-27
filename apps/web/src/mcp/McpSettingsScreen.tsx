import type { Grant, TwiggyTransport } from "@twiggy/contracts";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSession } from "../auth/SessionContext";
import { Button, Dialog } from "../components";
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
  const tokenHeadingRef = useRef<HTMLHeadingElement>(null);
  const [revealed, setRevealed] = useState(false);
  const [manualSelection, setManualSelection] = useState(0);
  const copyOp = useRef(0);

  useLayoutEffect(() => {
    copyOp.current += 1;
    setCopiedKey(null);
    setRevealed(false);
    setManualSelection(0);
    if (issuedSecret) {
      tokenHeadingRef.current?.focus({ preventScroll: true });
      tokenHeadingRef.current?.scrollIntoView({ block: "start" });
    }
  }, [issuedSecret]);

  useLayoutEffect(() => {
    if (manualSelection && revealed) {
      tokenInputRef.current?.focus();
      tokenInputRef.current?.select();
    }
  }, [manualSelection, revealed]);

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
    const op = ++copyOp.current;
    const startGen = generationRef.current;
    const current = () =>
      mountedRef.current &&
      generationRef.current === startGen &&
      op === copyOp.current &&
      (kind === "endpoint" || (issuedSecret && Date.parse(issuedSecret.expiresAt) > now()));
    if (!current()) return;
    setCopiedKey(null);
    setStatusMessage(null);
    try {
      await navigator.clipboard.writeText(value);
      if (!current()) return;
      setCopiedKey(kind);
      setStatusMessage(
        kind === "endpoint"
          ? "Copied MCP endpoint URL to clipboard."
          : "Copied one-time bearer token to clipboard.",
      );
    } catch {
      if (!current()) return;
      if (kind === "token") {
        setRevealed(true);
        setManualSelection((attempt) => attempt + 1);
      } else {
        endpointInputRef.current?.focus();
        endpointInputRef.current?.select();
      }
      setStatusMessage(
        "Clipboard access is unavailable. Long-press the selection and choose Copy, or press Ctrl+C or Command+C.",
      );
    }
  }

  async function handleIssueGrant() {
    if (
      issueInFlightRef.current !== null ||
      issuing ||
      loading ||
      issueNeedsReconciliationRef.current
    )
      return;
    const opId = ++issueOpRef.current;
    issueInFlightRef.current = opId;
    const startGen = generationRef.current;
    setIssuing(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      // Never auto-retry grant issuance after failure!
      const issued = await transport.issueGrant();
      if (
        !mountedRef.current ||
        issueOpRef.current !== opId ||
        generationRef.current !== startGen
      ) {
        return;
      }
      setIssuedSecret(issued);
      setStatusMessage("Grant created. Copy your token before leaving this page.");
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
    let timer: ReturnType<typeof setTimeout>;
    function expire() {
      setIssuedSecret(null);
      setStatusMessage("This grant has expired. Its one-time token is no longer available.");
    }
    function scheduleExpiry() {
      const remaining = expiresAt - now();
      if (!Number.isFinite(remaining) || remaining <= 0) return expire();
      // Timers are limited to a signed 32-bit delay. Longer grants need another check.
      const maxDelay = 2_147_000_000;
      timer =
        remaining > maxDelay ? setTimeout(scheduleExpiry, maxDelay) : setTimeout(expire, remaining);
    }
    scheduleExpiry();
    return () => clearTimeout(timer);
  }, [issuedSecret, now]);

  const nowMs = now();

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-serif text-2xl font-bold text-[var(--color-ink)]">MCP access</h1>
        <p className="mt-1 text-sm text-[var(--color-ink-muted)]">
          Connect external Model Context Protocol (MCP) clients to your Twiggy Genie account using
          scoped bearer tokens. The browser never calls MCP directly and never uses MCP grants for
          browser sign-in.
        </p>
      </div>

      {/* Configured MCP Endpoint & Connection Instructions */}
      <section
        aria-label="MCP endpoint configuration"
        className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] p-4 shadow-sm"
      >
        <h2 className="font-serif text-base font-semibold text-[var(--color-ink)]">
          Configured MCP endpoint
        </h2>
        <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
          Provide the documented <span className="font-mono text-[var(--color-ink)]">/mcp</span>{" "}
          endpoint and a personal bearer token in the{" "}
          <span className="font-mono text-[var(--color-ink)]">
            Authorization: Bearer &lt;token&gt;
          </span>{" "}
          header of your external MCP client. Treat bearer tokens like passwords and revoke any
          token you no longer use.
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            ref={endpointInputRef}
            type="text"
            aria-label="MCP endpoint URL"
            readOnly
            value={mcpEndpoint}
            onFocus={(event) => event.currentTarget.select()}
            className="min-w-0 flex-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 py-2 font-mono text-xs text-[var(--color-ink)]"
          />
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void handleCopy("endpoint", mcpEndpoint)}
          >
            {copiedKey === "endpoint" ? "Copied endpoint" : "Copy endpoint"}
          </Button>
        </div>

        <ol className="mt-3 list-inside list-decimal space-y-1 text-xs text-[var(--color-ink-muted)]">
          <li>Create an MCP access grant below and copy the one-time bearer token immediately.</li>
          <li>Configure your MCP client with the endpoint URL above and bearer authentication.</li>
          <li>Revoke the grant from this page at any time to disconnect the external client.</li>
        </ol>
      </section>

      {statusMessage && !issuedSecret ? (
        <p
          role="status"
          className="rounded-xl border border-[var(--color-teal)]/30 bg-[var(--color-teal-soft)] px-4 py-3 text-xs font-medium text-[var(--color-teal)]"
        >
          {statusMessage}
        </p>
      ) : null}

      {errorMessage ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--color-error)]/30 bg-[var(--color-error-soft)] px-4 py-3 text-xs text-[var(--color-error)]"
        >
          <span>{errorMessage}</span>
          <Button variant="secondary" size="sm" onClick={() => void loadGrants()}>
            Reload grants
          </Button>
        </div>
      ) : null}

      {/* One-time newly issued token banner */}
      {issuedSecret && Date.parse(issuedSecret.expiresAt) > nowMs ? (
        <section
          aria-label="New MCP access token"
          className="rounded-xl border-2 border-[var(--color-teal)] bg-[var(--color-teal-soft)]/60 p-4 shadow-sm"
        >
          <h2 ref={tokenHeadingRef} tabIndex={-1} className="text-lg font-semibold">
            New MCP bearer token
          </h2>
          <p className="mt-1 text-sm">
            Shown once · Expires {formatTimestamp(issuedSecret.expiresAt)}
          </p>
          <div className="mt-3 flex items-center gap-2">
            <input
              ref={tokenInputRef}
              type={revealed ? "text" : "password"}
              autoComplete="off"
              spellCheck={false}
              id="grant-token"
              data-testid="mcp-onetime-token"
              aria-label="One-time MCP bearer token"
              readOnly
              value={issuedSecret.token}
              onFocus={(event) => event.currentTarget.select()}
              className="min-w-0 flex-1 rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-surface-elevated)] px-3 py-2 font-mono text-sm"
            />
            <Button
              variant="secondary"
              onClick={() => {
                setManualSelection(0);
                setRevealed(!revealed);
              }}
            >
              {revealed ? "Hide token" : "Show token"}
            </Button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button onClick={() => void handleCopy("token", issuedSecret.token)}>
              {copiedKey === "token" ? "Copied token" : "Copy token"}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setIssuedSecret(null);
                setStatusMessage(
                  "Token hidden. The grant remains active until expiry or revocation.",
                );
                document.getElementById("create-grant")?.focus();
              }}
            >
              Dismiss token
            </Button>
          </div>
          <p role="status" className="mt-2 text-sm font-medium text-[var(--color-teal)]">
            {statusMessage}
          </p>
          <p className="mt-2 text-sm text-[var(--color-ink-secondary)]">
            Grant <span className="font-mono">{issuedSecret.id.slice(0, 8)}</span>. Keep this token
            private. Dismissing it or leaving this page removes it here. A copy may remain on your
            clipboard.
          </p>
        </section>
      ) : null}

      {/* Active & Expired Grants List */}
      <section
        aria-label="MCP access grants"
        className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] p-4 shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-serif text-base font-semibold text-[var(--color-ink)]">
              Personal access grants
            </h2>
            <p className="text-xs text-[var(--color-ink-muted)]">
              {issuedSecret
                ? "Creating another grant hides the token above. Copy it first. Both grants will remain active."
                : "You can only copy a token when you create it."}
            </p>
          </div>
          <Button
            size="sm"
            id="create-grant"
            disabled={loading || issueNeedsReconciliation}
            loading={issuing}
            loadingLabel="Creating grant…"
            onClick={() => void handleIssueGrant()}
          >
            {issueNeedsReconciliation
              ? "Reload grants before creating"
              : loading
                ? "Loading grants…"
                : "Create MCP grant"}
          </Button>
        </div>

        {loading && grants.length === 0 ? (
          <p className="mt-4 text-sm text-[var(--color-ink-muted)]">Loading your MCP grants…</p>
        ) : grants.length === 0 ? (
          <p className="mt-4 rounded-lg border border-dashed border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4 text-center text-xs text-[var(--color-ink-muted)]">
            No MCP grants have been created yet. Create a grant above to connect an external MCP
            client.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-[var(--color-border)]">
            {grants.map((grant) => {
              const expired = Date.parse(grant.expiresAt) <= nowMs;
              return (
                <li
                  key={grant.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-[var(--color-ink)]">
                        Grant {grant.id.slice(0, 8)}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                          expired
                            ? "border-[var(--color-warning)]/30 bg-[var(--color-warning-soft)] text-[var(--color-warning)]"
                            : "border-[var(--color-teal)]/30 bg-[var(--color-teal-soft)] text-[var(--color-teal)]"
                        }`}
                      >
                        {expired ? "Expired" : "Active"}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-[var(--color-ink-muted)]">
                      {expired ? "Expired" : "Expires"} {formatTimestamp(grant.expiresAt)}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={revokingId !== null}
                    loading={revokingId === grant.id}
                    loadingLabel="Revoking…"
                    onClick={() => setPendingRevoke(grant)}
                  >
                    Revoke
                  </Button>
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
            <p className="text-sm text-[var(--color-ink)]">
              Grant <span className="font-mono font-semibold">{pendingRevoke.id.slice(0, 8)}</span>{" "}
              (expires {formatTimestamp(pendingRevoke.expiresAt)}) will be permanently revoked.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setPendingRevoke(null)}>
                Cancel
              </Button>
              <Button
                size="sm"
                variant="destructive"
                loading={revokingId !== null}
                loadingLabel="Revoking…"
                onClick={() => void handleConfirmRevoke()}
              >
                Confirm revoke
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
