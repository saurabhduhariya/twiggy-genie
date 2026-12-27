import { useEffect, useState, type ReactNode } from "react";
import {
  BagIcon,
  Badge,
  BrandWordmark,
  Button,
  Drawer,
  IconButton,
  KeyIcon,
  MenuIcon,
  MessageIcon,
  ReceiptIcon,
  UserIcon,
} from "../components";
import {
  PRIMARY_NAV_ITEMS,
  type AppPath,
  type AppRouteId,
  type NavItem,
} from "../navigation/routes";

function NavIcon({ id }: { id: AppRouteId }) {
  switch (id) {
    case "chat":
      return <MessageIcon size={16} />;
    case "orders":
      return <ReceiptIcon size={16} />;
    case "profile":
      return <UserIcon size={16} />;
    case "mcp":
      return <KeyIcon size={16} />;
  }
}

type AppShellProps = {
  activeRoute?: AppRouteId;
  navItems?: readonly NavItem[];
  onNavigate?: (path: AppPath) => void;
  locationLabel: string;
  locationDetail?: string;
  modeBadge?: string;
  headerActions?: ReactNode;
  cartSummary?: { itemCount: number; totalLabel: string } | null;
  reviewRef?: string | null;
  cartPanel: ReactNode | ((continueInGenie: () => void) => ReactNode);
  children: ReactNode;
};

export function AppShell({
  activeRoute = "chat",
  navItems = PRIMARY_NAV_ITEMS,
  onNavigate,
  locationLabel,
  locationDetail,
  modeBadge,
  headerActions,
  cartSummary,
  reviewRef,
  cartPanel,
  children,
}: AppShellProps) {
  const [navOpen, setNavOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [focusTarget, setFocusTarget] = useState<"chat-composer" | "checkout-heading" | null>(null);

  const panel =
    typeof cartPanel === "function"
      ? cartPanel(() => {
          setCartOpen(false);
          setFocusTarget("chat-composer");
          onNavigate?.("/chat");
        })
      : cartPanel;

  useEffect(() => {
    if (!reviewRef || !document.getElementById("checkout-heading")) return;
    setCartOpen(false);
    setFocusTarget("checkout-heading");
  }, [reviewRef]);

  // Wait for the drawer's focus trap and restoration cleanup to finish.
  useEffect(() => {
    if (cartOpen || !focusTarget) return;
    setFocusTarget(null);
    const target = document.getElementById(focusTarget);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: focusTarget === "chat-composer" ? "center" : "start" });
  }, [cartOpen, focusTarget]);

  const itemLabel = cartSummary
    ? `${cartSummary.itemCount} ${cartSummary.itemCount === 1 ? "item" : "items"}`
    : null;

  function renderNavItem(item: NavItem, mobile = false) {
    const isActive = item.id === activeRoute;
    const baseClasses = mobile
      ? "flex min-h-11 w-full items-center justify-between gap-3 rounded-[var(--radius-md)] px-3 py-2 text-left text-sm font-semibold"
      : "inline-flex min-h-10 shrink-0 whitespace-nowrap items-center gap-1.5 rounded-[var(--radius-md)] px-3 py-1.5 text-sm font-semibold transition-colors";

    if (item.available) {
      return (
        <a
          key={item.id}
          href={item.path}
          aria-current={isActive ? "page" : undefined}
          onClick={(event) => {
            event.preventDefault();
            onNavigate?.(item.path);
            setNavOpen(false);
          }}
          className={`${baseClasses} ${
            isActive
              ? "border border-[var(--color-teal-border)] bg-[var(--color-teal-soft)] text-[var(--color-teal)]"
              : "border border-transparent text-[var(--color-ink-secondary)] hover:bg-[var(--color-surface)] hover:text-[var(--color-ink)]"
          }`}
        >
          <span className="inline-flex items-center gap-2">
            <NavIcon id={item.id} />
            <span>{item.label}</span>
          </span>
          {mobile && isActive && <Badge tone="teal">Active</Badge>}
        </a>
      );
    }

    return (
      <span
        key={item.id}
        aria-disabled="true"
        title={`${item.label} is scheduled for ${item.plannedPhase ?? "a later phase"}`}
        className={`${baseClasses} cursor-not-allowed border border-transparent text-[var(--color-disabled-ink)]`}
      >
        <span className="inline-flex items-center gap-2">
          <NavIcon id={item.id} />
          <span>{item.label}</span>
        </span>
        {mobile ? (
          <Badge tone="neutral">Unavailable · {item.plannedPhase}</Badge>
        ) : (
          <span className="sr-only"> (unavailable in R1, planned for {item.plannedPhase})</span>
        )}
      </span>
    );
  }

  return (
    <div
      className={[
        "app-shell flex min-h-dvh flex-col bg-[var(--color-canvas)] text-[var(--color-ink)]",
        activeRoute === "chat" || activeRoute === "profile" ? "paper-theme" : "",
      ].join(" ")}
    >
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <header className="sticky top-0 z-30 border-b border-[var(--color-border)] bg-[var(--color-canvas)]">
        <div className="mx-auto flex max-w-[var(--shell-max-width)] items-center justify-between gap-2 px-3 py-2.5 sm:px-6">
          <BrandWordmark compact />

          <nav aria-label="Primary" className="hidden items-center gap-1 lg:flex">
            {navItems.map((item) => renderNavItem(item, false))}
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            {headerActions}
            {modeBadge && (
              <span className={headerActions ? "hidden sm:inline-flex" : "inline-flex"}>
                <Badge tone="saffron">{modeBadge}</Badge>
              </span>
            )}
            <IconButton
              label="Open navigation menu"
              variant="secondary"
              className="lg:hidden"
              onClick={() => setNavOpen(true)}
            >
              <MenuIcon size={20} />
            </IconButton>
          </div>
        </div>
      </header>

      <div className="mx-auto grid w-full max-w-[var(--shell-max-width)] flex-1 grid-cols-1 gap-6 px-3 pt-5 pb-24 sm:px-6 lg:grid-cols-[minmax(0,1fr)_var(--cart-panel-width)] lg:items-start lg:gap-8 lg:pt-7 lg:pb-12">
        <main id="main-content" tabIndex={-1} className="min-w-0 focus:outline-none">
          {children}
        </main>

        <aside
          aria-label="Order cart"
          aria-description={`Delivering to ${locationLabel}`}
          className="paper-theme hidden lg:sticky lg:top-[5.25rem] lg:block"
        >
          {panel}
        </aside>
      </div>

      <footer className="hidden border-t border-[var(--color-border)] bg-[var(--color-surface)] py-4 text-xs text-[var(--color-ink-muted)] lg:block">
        <div className="mx-auto flex max-w-[var(--shell-max-width)] flex-wrap items-center justify-between gap-2 px-6">
          <span>Twiggy Genie · Simulated food-ordering assistant</span>
        </div>
      </footer>

      <section
        aria-label="Cart summary"
        className="mobile-cart paper-theme fixed inset-x-0 bottom-0 z-30 border-t border-[var(--color-border-strong)] bg-[var(--color-surface-elevated)] px-3 py-2.5 shadow-[var(--shadow-overlay)] lg:hidden"
      >
        <div className="mx-auto flex max-w-[var(--shell-max-width)] items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-teal-soft)] text-[var(--color-teal)]">
              <BagIcon size={18} />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-[var(--color-ink)]">
                {itemLabel ? `Cart · ${itemLabel}` : "Cart"}
              </p>
              <p className="tabular-price text-xs text-[var(--color-ink-muted)]">
                {cartSummary ? `Total ${cartSummary.totalLabel}` : "Cart not loaded"}
              </p>
            </div>
          </div>
          <Button variant="secondary" size="sm" onClick={() => setCartOpen(true)}>
            Open cart
          </Button>
        </div>
      </section>

      <Drawer
        open={navOpen}
        onClose={() => setNavOpen(false)}
        title="Navigation"
        description={`Delivering to ${locationLabel}${locationDetail ? ` · ${locationDetail}` : ""}`}
        side="right"
      >
        <nav aria-label="Mobile primary" className="flex flex-col gap-1.5">
          {navItems.map((item) => renderNavItem(item, true))}
        </nav>
        <p className="mt-5 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3 text-xs leading-relaxed text-[var(--color-ink-muted)]">
          Open an order to review its details, follow server status updates, or request
          cancellation. MCP grants are shown once when created and can be revoked here.
        </p>
      </Drawer>

      <Drawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        title="Order cart"
        panelClassName="paper-theme"
        description={cartSummary ? `${itemLabel} · ${cartSummary.totalLabel}` : "Cart not loaded"}
        side="bottom"
      >
        {panel}
      </Drawer>
    </div>
  );
}
