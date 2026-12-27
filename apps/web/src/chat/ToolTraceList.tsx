import type { Tool } from "@twiggy/contracts";
import { Badge } from "../components";
import type { ToolTraceItem } from "./streamReducer";

const TOOL_LABELS: Record<Tool, string> = {
  search_restaurants: "Search restaurants",
  get_menu: "Inspect menu",
  add_to_cart: "Add to cart",
  view_cart: "Check cart",
  preview_order: "Preview order",
  place_order: "Place order",
  track_order: "Track order",
  cancel_order: "Cancel order",
  update_cart_item: "Update quantity",
  remove_cart_item: "Remove item",
  swap_cart_item: "Swap dish",
  set_cart_limits: "Update cart limits",
};

type ToolTraceListProps = {
  traces: readonly ToolTraceItem[];
  defaultOpen?: boolean;
};

export function ToolTraceList({ traces, defaultOpen = false }: ToolTraceListProps) {
  if (traces.length === 0) return null;

  const failedCount = traces.filter((t) => t.status === "failed").length;

  const running = traces.find((t) => t.status === "running");
  const finished = traces.filter((t) => t.status !== "running");
  const summaryLabel =
    failedCount > 0
      ? `${finished.length} tool ${finished.length === 1 ? "check" : "checks"} · ${failedCount} failed`
      : `${finished.length} tool ${finished.length === 1 ? "check" : "checks"} completed`;

  return (
    <>
      {running && (
        <p role="status" className="helper">
          {TOOL_LABELS[running.tool]}…
        </p>
      )}
      {finished.length > 0 && (
        <details open={defaultOpen} className="helper max-w-full">
          <summary className="action-link">
            View checks <span className="sr-only">{summaryLabel}</span>
            {failedCount > 0 && ` · ${failedCount} failed`}
          </summary>
          <ul className="mt-2 flex flex-col gap-1.5 border-t border-[var(--color-border)] pt-2">
            {finished.map((trace) => (
              <li
                key={trace.callId}
                className="flex flex-wrap items-start justify-between gap-2 rounded-[var(--radius-sm)] bg-[var(--color-surface-elevated)] px-2.5 py-1.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-[var(--color-ink)]">
                      {TOOL_LABELS[trace.tool]}
                    </span>
                    <span className="font-mono text-sm text-[var(--color-ink-muted)]">
                      {trace.tool}
                    </span>
                    {trace.status === "succeeded" && <Badge tone="success">OK</Badge>}
                    {trace.status === "failed" && (
                      <Badge tone="error">Failed{trace.code ? ` · ${trace.code}` : ""}</Badge>
                    )}
                  </div>
                  {trace.summary && (
                    <p className="mt-0.5 break-words text-sm text-[var(--color-ink-secondary)]">
                      {trace.summary}
                    </p>
                  )}
                </div>
                {trace.elapsedMs !== undefined && (
                  <span className="tabular-price shrink-0 text-sm text-[var(--color-ink-muted)]">
                    {trace.elapsedMs} ms
                  </span>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
