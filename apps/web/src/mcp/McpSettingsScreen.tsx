import type { Grant, TwiggyTransport } from "@twiggy/contracts";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSession } from "../auth/SessionContext";
import { Button, Dialog, ArrowIcon, CheckCircleIcon } from "../components";
import type { AppPath } from "../navigation/routes";

const formatTimestamp = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(new Date(iso));
import { isAbortedError, normalizeError } from "../auth/errors";

function CopyLabel({ target, copied }: { target: "token" | "endpoint"; copied: boolean }) {
  // Keep both labels in the same grid cell so the button never changes size.
  return (
    <span className="copy-label">
      <span aria-hidden={copied}>Copy {target}</span>
      <span aria-hidden={!copied} data-copied={copied || undefined}>
        <CheckCircleIcon size={16} />
        Copied {target}
      </span>
    </span>
  );
}

type IssuedGrant = Awaited<ReturnType<TwiggyTransport["issueGrant"]>>;

export type McpSettingsScreenProps = {
  onNavigate: (path: AppPath) => void;
  now?: () => number;
};

function getConfiguredMcpEndpoint(): string {
  if (typeof window !== "undefined" && window.location?.origin) {
    return `${window.location.origin}/mcp`;
  }
  return "/mcp";
}

export function McpSettingsScreen({ now = Date.now, onNavigate }: McpSettingsScreenProps) {
  const { transport, sessionGeneration } = useSession();

  const [replace, setReplace] = useState(false);
  const [listCurrent, setListCurrent] = useState(false);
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
  useEffect(() => {
    if (!copiedKey) return;
    const timer = setTimeout(() => setCopiedKey(null), 2000);
    return () => clearTimeout(timer);
  }, [copiedKey]);

  const copyMessage =
    copiedKey === "token"
      ? "Copied one-time bearer token to clipboard."
      : copiedKey === "endpoint"
        ? "Copied MCP endpoint URL to clipboard."
        : null;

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
    setListCurrent(false);
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await transport.grants();
      if (!mountedRef.current || loadOpRef.current !== opId || generationRef.current !== startGen) {
        return false;
      }
      setListCurrent(true);
      setGrants(res.tokens);
      setIssuedSecret((current) =>
        current && res.tokens.some((g) => g.id === current.id) ? current : null,
      );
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
      !listCurrent ||
      revokingId !== null ||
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
      setErrorMessage("A grant may have been created. Reload grants before creating another.");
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
      setPendingRevoke(null);
      setStatusMessage("Revocation could not be confirmed. Check the updated grant list.");
      await loadGrants();
    } finally {
      if (revokeInFlightRef.current === opId) {
        revokeInFlightRef.current = null;
      }
      if (mountedRef.current && generationRef.current === startGen) {
        setRevokingId(null);
        document.getElementById("grant-list")?.focus();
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

  useEffect(() => {
    if (errorMessage) document.getElementById("grant-failure")?.focus();
  }, [errorMessage]);
  const nowMs = now();

  const create = (
    <Button
      id="create-grant"
      disabled={!listCurrent || loading || issueNeedsReconciliation || !!revokingId}
      loading={issuing}
      loadingLabel="Creating grant…"
      onClick={() => (issuedSecret ? setReplace(true) : void handleIssueGrant())}
    >
      {issueNeedsReconciliation
        ? "Reload grants before creating"
        : loading
          ? "Loading grants…"
          : "Create MCP grant"}
    </Button>
  );
  return (
    <div className="access">
      <div className="pair">
        <span className="text-sm font-semibold text-[var(--color-teal)]">MCP Access</span>
        <a className="action-link" href="#grant-list">
          Manage grants ↓
        </a>
      </div>
      {!issuedSecret && (
        <>
          <h1>Connect an assistant</h1>
          <p className="mt-2 max-w-prose">
            Start a cart in a compatible AI assistant like OpenCode, then review it here. Both use
            the same menu, cart and orders.
          </p>
        </>
      )}
      {errorMessage && (
        <div
          role="alert"
          id="grant-failure"
          tabIndex={-1}
          className="pair my-3 rounded-lg bg-[var(--color-error-soft)] p-3 text-[var(--color-error)]"
        >
          {errorMessage}
          <Button size="sm" variant="secondary" onClick={() => void loadGrants()}>
            Reload grants
          </Button>
        </div>
      )}
      {(statusMessage || copyMessage) && !issuedSecret && (
        <p role="status" className="my-3 text-[var(--color-teal)]">
          {statusMessage ?? copyMessage}
        </p>
      )}
      <div className="access-columns">
        <div>
          {issuedSecret && Date.parse(issuedSecret.expiresAt) > nowMs ? (
            <section aria-label="New MCP access token">
              <h1 ref={tokenHeadingRef} tabIndex={-1}>
                Copy your token now
              </h1>
              <p className="mt-2">
                You won’t see it again after you dismiss it, leave this page or sign out.
              </p>
              <p className="risk">
                Treat this token like a password. Anyone with it can order on your account. Never
                paste it into chat.
              </p>
              <strong>New access grant · {issuedSecret.id.slice(0, 8)}</strong>
              <p className="helper">Expires {formatTimestamp(issuedSecret.expiresAt)}</p>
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
                <Button
                  className="decision"
                  onClick={() => void handleCopy("token", issuedSecret.token)}
                >
                  <CopyLabel target="token" copied={copiedKey === "token"} />
                </Button>
                <Button
                  variant="ghost"
                  className="w-full"
                  onClick={() => {
                    setIssuedSecret(null);
                    setStatusMessage(
                      "Token hidden. The grant remains active until expiry or revocation.",
                    );
                    requestAnimationFrame(() => document.getElementById("create-grant")?.focus());
                  }}
                >
                  Dismiss token
                </Button>
              </div>
              <p role="status" className="mt-2 text-sm font-medium text-[var(--color-teal)]">
                {statusMessage ?? copyMessage}
              </p>

              <p className="helper mb-5">
                A copy may remain on your clipboard. Dismissing the token keeps the grant active.
              </p>
            </section>
          ) : (
            <>
              <section className="access-step">
                <span>01</span>
                <div>
                  <h2 className="dish-name">Create an access grant</h2>
                  <p>Each grant lasts seven days. You can revoke it sooner.</p>
                  <p className="risk">
                    Anyone with the token can change your cart, place simulated orders and cancel
                    eligible orders without approval here. Use a trusted assistant that asks before
                    ordering.
                  </p>
                  {create}
                </div>
              </section>
              <section className="access-step">
                <span>02</span>
                <div>
                  <h2 className="dish-name">Copy your token</h2>
                  <p>
                    You’ll see it once. Use your assistant’s secure settings. Never paste the token
                    into a chat.
                  </p>
                </div>
              </section>
            </>
          )}
          <section className="access-step" aria-label="MCP endpoint configuration">
            {!issuedSecret && <span>03</span>}
            <div>
              <h2 className="dish-name">Connect your assistant</h2>
              <p>
                Add the server address and token in your assistant’s secure MCP settings. Ask it to
                show your cart.
              </p>
              <details>
                <summary className="action-link">Server address and setup details ↓</summary>
                <p className="helper">
                  Streamable HTTP · Set the bearer token in the authentication field.
                </p>
                <code className="text-sm">Authorization: Bearer &lt;token&gt;</code>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <input
                    ref={endpointInputRef}
                    type="text"
                    aria-label="MCP endpoint URL"
                    readOnly
                    value={mcpEndpoint}
                    onFocus={(event) => event.currentTarget.select()}
                    className="min-w-0 flex-1 rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-surface-subtle)] px-3 py-2 font-mono text-sm text-[var(--color-ink)]"
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleCopy("endpoint", mcpEndpoint)}
                  >
                    <CopyLabel target="endpoint" copied={copiedKey === "endpoint"} />
                  </Button>
                </div>
              </details>
            </div>
          </section>
        </div>
        <section aria-label="MCP access grants" className="summary-paper space-y-4">
          <h2 id="grant-list" tabIndex={-1}>
            Access grants
          </h2>
          {loading ? (
            <p className="helper">Checking access…</p>
          ) : !listCurrent ? (
            <p className="helper">Grant list unavailable</p>
          ) : (
            !grants.length && <p className="helper">No active grants.</p>
          )}
          <ul>
            {grants.map((grant) => {
              const expired = Date.parse(grant.expiresAt) <= nowMs;
              return (
                <li key={grant.id} className="border-t border-[var(--color-border)] py-4">
                  <div className="pair">
                    <strong>Grant {grant.id.slice(0, 8)}</strong>
                    <span className="helper">{expired ? "Expired" : "Active"}</span>
                  </div>
                  <p className="helper">
                    {expired ? "Expired" : "Expires"} {formatTimestamp(grant.expiresAt)}
                  </p>
                  <details>
                    <summary className="action-link">Full reference</summary>
                    <code className="text-sm">{grant.id}</code>
                  </details>
                  {!expired && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!listCurrent || !!revokingId || issuing}
                      onClick={() => setPendingRevoke(grant)}
                    >
                      Revoke access
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
          {issuedSecret && (
            <div className="space-y-3">
              <p className="helper">
                Creating another grant replaces the token shown here. Both grants will remain
                active.
              </p>
              {create}
            </div>
          )}
          <div className="border-t border-[var(--color-border)] pt-5">
            <h3>Already using an assistant?</h3>
            <p className="helper mt-2">
              Open your cart and choose Refresh to see the latest items. You can review them with
              Genie.
            </p>
            <button type="button" className="action-link mt-2" onClick={() => onNavigate("/chat")}>
              Go to Genie <ArrowIcon />
            </button>
          </div>
        </section>
      </div>
      <Dialog
        open={replace && !!issuedSecret}
        onClose={() => setReplace(false)}
        title="Replace the displayed token?"
      >
        <p>
          Copy the current token first. You won’t see it again. Both grants will remain active for
          up to seven days. Anyone with either token can change your cart, place simulated orders
          and cancel eligible orders.
        </p>
        <div className="pair mt-4">
          <Button variant="secondary" data-safe-focus="" onClick={() => setReplace(false)}>
            Keep token
          </Button>
          <Button
            onClick={() => {
              setReplace(false);
              void handleIssueGrant();
            }}
          >
            Create another grant
          </Button>
        </div>
      </Dialog>
      <Dialog
        open={pendingRevoke !== null}
        title="Revoke access?"
        description="Every assistant using this grant will lose access."
        onClose={() => {
          if (!revokingId) setPendingRevoke(null);
        }}
      >
        {pendingRevoke ? (
          <div className="space-y-4">
            <p className="text-sm text-[var(--color-ink)]">
              Grant <span className="font-mono font-semibold">{pendingRevoke.id}</span> (expires{" "}
              {formatTimestamp(pendingRevoke.expiresAt)}) will be permanently revoked.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                data-safe-focus=""
                variant="secondary"
                size="sm"
                onClick={() => setPendingRevoke(null)}
              >
                Keep access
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
