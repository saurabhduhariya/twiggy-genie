import { useCallback, useEffect, useState, useRef, type ReactNode } from "react";
import {
  BagIcon,
  Badge,
  BrandWordmark,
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
  editingRequest?: number;
  reviewing?: boolean;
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
  editingRequest = 0,
  reviewing,
  reviewRef,
  cartPanel,
  children,
}: AppShellProps) {
  const [navOpen, setNavOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [focusTarget, setFocusTarget] = useState<"chat-composer" | "checkout-heading" | null>(null);

  const showCart = activeRoute === "chat" && !reviewing && Boolean(cartSummary?.itemCount);
  const previousEdit = useRef(editingRequest);
  const openCart = useCallback(() => {
    const rail = document.getElementById("cart-rail");
    if (rail?.offsetWidth) {
      rail.focus();
      rail.scrollTop = 0;
    } else setCartOpen(true);
  }, []);
  useEffect(() => {
    if (previousEdit.current === editingRequest) return;
    previousEdit.current = editingRequest;
    openCart();
  }, [editingRequest, openCart]);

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
          className={
            mobile
              ? `${baseClasses} ${
                  isActive
                    ? "border border-[var(--color-teal-border)] bg-[var(--color-teal-soft)] text-[var(--color-teal)]"
                    : "border border-transparent text-[var(--color-ink-secondary)] hover:bg-[var(--color-surface)] hover:text-[var(--color-ink)]"
                }`
              : undefined
          }
        >
          <span className="inline-flex items-center gap-2">
            {mobile && <NavIcon id={item.id} />}
            <span>
              {item.label}
              {mobile && item.id === "mcp" && (
                <span className="block helper">Connect an assistant</span>
              )}
            </span>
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
          {mobile && <NavIcon id={item.id} />}
          <span>
            {item.label}
            {mobile && item.id === "mcp" && (
              <span className="block helper">Connect an assistant</span>
            )}
          </span>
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
    <div className="app-shell flex min-h-dvh flex-col">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {modeBadge && (
        <div className="text-center">
          <Badge tone="saffron">{modeBadge}</Badge>
        </div>
      )}
      <header className="app-header">
        <div className="app-frame">
          <a href="/" className="inline-flex min-h-11 items-center">
            <BrandWordmark compact />
          </a>
          <nav aria-label="Primary" className="hidden items-center gap-8 lg:flex">
            {navItems.map((item) => renderNavItem(item))}
          </nav>
          <div className="flex items-center">
            <div className="hidden items-center gap-1 lg:flex">{headerActions}</div>
            <button
              type="button"
              aria-label={
                cartSummary?.itemCount ? `Open cart · ${cartSummary.totalLabel}` : "Open cart"
              }
              onClick={openCart}
              aria-description={`Delivering to ${locationLabel}`}
              className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg text-sm font-semibold hover:bg-[var(--color-teal-soft)] lg:border lg:border-[var(--color-border-strong)] lg:px-4"
            >
              <BagIcon size={20} />
              <span className="hidden lg:inline">
                Cart{cartSummary?.itemCount ? ` · ${cartSummary.totalLabel}` : ""}
              </span>
            </button>
            <IconButton
              label="Open navigation menu"
              className="lg:hidden"
              onClick={() => setNavOpen(true)}
            >
              <MenuIcon size={20} />
            </IconButton>
          </div>
        </div>
      </header>
      <div className={`app-frame app-grid ${showCart ? "with-cart" : ""}`}>
        <main id="main-content" tabIndex={-1} className="focus:outline-none">
          {children}
        </main>
        {showCart && !cartOpen && (
          <aside
            id="cart-rail"
            tabIndex={-1}
            aria-label="Order cart"
            aria-description={`Delivering to ${locationLabel}`}
            className="cart-rail hidden lg:block"
          >
            {panel}
          </aside>
        )}
      </div>
      {showCart && (
        <section aria-label="Cart summary" className="mobile-cart lg:hidden">
          <button type="button" onClick={openCart} className="pair">
            <span className="inline-flex items-center gap-2">
              <BagIcon /> View cart · {itemLabel}
            </span>
            {cartSummary?.totalLabel}
          </button>
        </section>
      )}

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
        <div className="mt-4 border-t border-[var(--color-border)] pt-4">{headerActions}</div>
      </Drawer>

      <Drawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        title="Order cart"
        panelClassName="cart-drawer"
        description={cartSummary ? `${itemLabel} · ${cartSummary.totalLabel}` : "Cart not loaded"}
        side="bottom"
      >
        {panel}
      </Drawer>
    </div>
  );
}
