import { useEffect, useId, useRef, type ReactNode } from "react";
import { IconButton } from "./Button";
import { CloseIcon } from "./Icons";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "summary",
  "button:not([disabled])",
  "input:not([disabled])",
  "textarea:not([disabled])",
  "select:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

type OverlayProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
};

function useFocusManagement(
  open: boolean,
  onClose: () => void,
  panelRef: React.RefObject<HTMLDivElement | null>,
) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const panel = panelRef.current;
    if (panel) {
      const focusable = panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      const first = panel.querySelector<HTMLElement>("[data-safe-focus]") ?? focusable[0] ?? panel;
      first.focus();
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) return;
      const focusable = Array.from(
        panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      );
      if (focusable.length === 0) {
        event.preventDefault();
        panelRef.current.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = originalOverflow;
      previousFocusRef.current?.focus({ preventScroll: true });
    };
  }, [open, panelRef]);
}

export function Dialog({ open, onClose, title, description, children, footer }: OverlayProps) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  useFocusManagement(open, onClose, panelRef);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        tabIndex={-1}
        aria-label={`Dismiss ${title}`}
        onClick={onClose}
        className="fixed inset-0 cursor-default bg-[color-mix(in_srgb,var(--color-ink)_45%,transparent)]"
      />
      <div
        ref={panelRef}
        role="dialog"
        data-overlay-panel=""
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className="relative z-10 flex max-h-[calc(100dvh-2rem)] w-full max-w-md flex-col overflow-y-auto rounded-[var(--radius-lg)] border border-[var(--color-border-strong)] bg-[var(--color-surface-elevated)] shadow-[var(--shadow-overlay)]"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--color-border)] px-5 py-4">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-bold text-[var(--color-ink)]">
              {title}
            </h2>
            {description && (
              <p id={descriptionId} className="mt-1 text-sm text-[var(--color-ink-muted)]">
                {description}
              </p>
            )}
          </div>
          <IconButton label={`Close ${title}`} onClick={onClose}>
            <CloseIcon size={18} />
          </IconButton>
        </div>
        <div className="max-h-[70dvh] overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

type DrawerProps = OverlayProps & {
  side?: "right" | "bottom";
  panelClassName?: string;
};

export function Drawer({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  side = "right",
  panelClassName = "",
}: DrawerProps) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  useFocusManagement(open, onClose, panelRef);

  if (!open) return null;

  const isBottom = side === "bottom";

  return (
    <div
      className={`fixed inset-0 z-50 flex ${
        isBottom ? "items-end justify-center" : "items-stretch justify-end"
      }`}
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label={`Dismiss ${title}`}
        onClick={onClose}
        className="fixed inset-0 cursor-default bg-[color-mix(in_srgb,var(--color-ink)_45%,transparent)]"
      />
      <div
        ref={panelRef}
        role="dialog"
        data-overlay-panel=""
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={[
          "relative z-10 flex flex-col border-[var(--color-border-strong)] bg-[var(--color-surface-elevated)] shadow-[var(--shadow-overlay)]",
          isBottom
            ? "max-h-[85dvh] w-full max-w-xl rounded-t-[var(--radius-lg)] border-t"
            : "h-full w-full max-w-sm border-l",
          panelClassName,
        ].join(" ")}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--color-border)] px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-bold text-[var(--color-ink)]">
              {title}
            </h2>
            {description && (
              <p id={descriptionId} className="mt-0.5 text-sm text-[var(--color-ink-muted)]">
                {description}
              </p>
            )}
          </div>
          <IconButton label={`Close ${title}`} onClick={onClose}>
            <CloseIcon size={18} />
          </IconButton>
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5">{children}</div>
        {footer && (
          <div className="border-t border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 sm:px-5">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
