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

  const runningCount = traces.filter((t) => t.status === "running").length;
  const failedCount = traces.filter((t) => t.status === "failed").length;

  const summaryLabel =
    runningCount > 0
      ? `Running ${runningCount} tool ${runningCount === 1 ? "check" : "checks"} (${traces.length} total)`
      : failedCount > 0
        ? `${traces.length} tool ${traces.length === 1 ? "check" : "checks"} · ${failedCount} failed`
        : `${traces.length} tool ${traces.length === 1 ? "check" : "checks"} completed`;

  return (
    <details
      open={defaultOpen || runningCount > 0}
      className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-xs text-[var(--color-ink-secondary)]"
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-semibold text-[var(--color-ink)]">
        <span>{summaryLabel}</span>
        <span className="text-[0.6875rem] font-medium text-[var(--color-ink-muted)]">
          Toggle trace
        </span>
      </summary>

      <ul className="mt-2 flex flex-col gap-1.5 border-t border-[var(--color-border)] pt-2">
        {traces.map((trace) => (
          <li
            key={trace.callId}
            className="flex flex-wrap items-start justify-between gap-2 rounded-[var(--radius-sm)] bg-[var(--color-surface-elevated)] px-2.5 py-1.5"
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-[var(--color-ink)]">
                  {TOOL_LABELS[trace.tool]}
                </span>
                <span className="font-mono text-[0.6875rem] text-[var(--color-ink-muted)]">
                  {trace.tool}
                </span>
                {trace.status === "running" && <Badge tone="saffron">Running</Badge>}
                {trace.status === "succeeded" && <Badge tone="success">OK</Badge>}
                {trace.status === "failed" && (
                  <Badge tone="error">
                    Failed{trace.code ? ` · ${trace.code}` : ""}
                  </Badge>
                )}
              </div>
              {trace.summary && (
                <p className="mt-0.5 break-words text-[0.75rem] text-[var(--color-ink-secondary)]">
                  {trace.summary}
                </p>
              )}
            </div>
            {trace.elapsedMs !== undefined && (
              <span className="tabular-price shrink-0 text-[0.6875rem] text-[var(--color-ink-muted)]">
                {trace.elapsedMs} ms
              </span>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}
