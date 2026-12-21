import { useCallback, useEffect, useState } from "react";
import type { TwiggyTransport } from "@twiggy/contracts";
import { isAbortedError } from "../auth/errors";
import { LoginScreen } from "../auth/LoginScreen";
import { PasswordResetScreen } from "../auth/PasswordResetScreen";
import { SessionProvider, useSession } from "../auth/SessionContext";
import { SignupScreen } from "../auth/SignupScreen";
import { VerificationPendingScreen } from "../auth/VerificationPendingScreen";
import {
  Alert,
  BagIcon,
  Badge,
  BrandWordmark,
  Button,
  Card,
  Divider,
  EmptyState,
  ErrorState,
  LoadingState,
  SectionHeading,
} from "../components";
import { ChatWorkspace, type ChatExamplePrompt } from "../chat/ChatWorkspace";
import {
  extractChatConversationId,
  normalizePathname,
  resolveEffectiveRoute,
} from "../navigation/router";
import { R2_NAV_ITEMS, type AppPath } from "../navigation/routes";
import { ProfileScreen } from "../profile/ProfileScreen";
import { SetupScreen } from "../profile/SetupScreen";
import { formatBudgetInr } from "../profile/validation";
import { AppShell } from "./AppShell";

type GenieAppProps = {
  transport: TwiggyTransport;
  createId?: () => string;
  modeBadge?: string;
  initialPath?: AppPath;
  syncHistory?: boolean;
  chatExamples?: readonly ChatExamplePrompt[];
};

function ProtectedWorkspace({
  path,
  onNavigate,
  modeBadge,
  chatExamples,
}: {
  path: "/chat" | `/chat/${string}` | "/profile" | "/orders" | "/settings/mcp";
  onNavigate: (next: AppPath) => void;
  modeBadge?: string;
  chatExamples?: readonly ChatExamplePrompt[];
}) {
  const { profile, addresses, cart, loadCart, signOut } = useSession();
  const [cartBusy, setCartBusy] = useState(false);
  const [cartError, setCartError] = useState<string | null>(null);
  const [signOutBusy, setSignOutBusy] = useState(false);

  const activeAddress = addresses.find((a) => a.id === profile?.addressId) ?? null;
  const locationLabel = activeAddress?.city ?? "Saved address";
  const locationDetail = activeAddress?.label;
  const conversationId = extractChatConversationId(path);
  const isChatPath = path === "/chat" || conversationId !== null;

  const itemCount = cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0;
  const totalLabel = cart ? `₹${(cart.totalPaise / 100).toLocaleString("en-IN")}` : "₹0";

  async function handleLoadCart() {
    if (cartBusy) return;
    setCartBusy(true);
    setCartError(null);
    try {
      await loadCart();
    } catch (err) {
      if (isAbortedError(err)) return;
      setCartError("Could not load cart snapshot.");
    } finally {
      setCartBusy(false);
    }
  }

  async function handleSignOut() {
    if (signOutBusy) return;
    setSignOutBusy(true);
    try {
      await signOut();
      onNavigate("/login");
    } catch (err) {
      if (isAbortedError(err)) return;
      setSignOutBusy(false);
    }
  }

  const cartPanel = (
    <Card as="section" tone="elevated" aria-label="Cart summary panel">
      <SectionHeading
        title="Your cart"
        subtitle={profile ? `Cap ${formatBudgetInr(profile.budget)}` : "No profile cap"}
        action={
          <Badge tone="neutral">
            {itemCount} {itemCount === 1 ? "item" : "items"}
          </Badge>
        }
      />
      <Divider />
      {cartError && (
        <div className="mb-3">
          <Alert tone="error">{cartError}</Alert>
        </div>
      )}
      {cart && cart.items.length > 0 ? (
        <ul className="flex flex-col gap-2 text-sm">
          {cart.items.map((line) => (
            <li key={line.dish.id} className="flex items-center justify-between gap-2">
              <span className="truncate font-medium text-[var(--color-ink)]">
                {line.quantity}× {line.dish.name}
              </span>
              <span className="tabular-price shrink-0 text-[var(--color-ink-secondary)]">
                ₹{line.linePaise / 100}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          icon={<BagIcon size={22} />}
          title={cart ? "Your cart is empty" : "Cart not loaded yet"}
          description="Interactive cart editing and checkout review arrive in R4."
        />
      )}
      <div className="mt-3">
        <Button
          variant="secondary"
          size="sm"
          loading={cartBusy}
          loadingLabel="Loading cart…"
          onClick={handleLoadCart}
          className="w-full"
        >
          Check cart snapshot
        </Button>
      </div>
      <Divider />
      <div className="flex items-center justify-between text-sm">
        <span className="text-[var(--color-ink-muted)]">Estimated total</span>
        <span className="tabular-price font-semibold text-[var(--color-ink)]">{totalLabel}</span>
      </div>
    </Card>
  );

  const activeRoute =
    path === "/profile"
      ? "profile"
      : path === "/orders"
        ? "orders"
        : path === "/settings/mcp"
          ? "mcp"
          : "chat";

  return (
    <AppShell
      activeRoute={activeRoute}
      navItems={R2_NAV_ITEMS}
      onNavigate={onNavigate}
      locationLabel={locationLabel}
      {...(locationDetail ? { locationDetail } : {})}
      {...(modeBadge ? { modeBadge } : {})}
      headerActions={
        <Button
          variant="ghost"
          size="sm"
          loading={signOutBusy}
          loadingLabel="Signing out…"
          onClick={handleSignOut}
        >
          Sign out
        </Button>
      }
      cartSummary={{ itemCount, totalLabel }}
      cartPanel={cartPanel}
    >
      {path === "/profile" ? (
        <ProfileScreen />
      ) : isChatPath ? (
        <ChatWorkspace
          initialConversationId={conversationId}
          onConversationIdChange={(nextConvId) => {
            const target: AppPath = `/chat/${nextConvId}`;
            if (path !== target) {
              onNavigate(target);
            }
          }}
          {...(chatExamples ? { examples: chatExamples } : {})}
        />
      ) : (
        <Card as="section">
          <SectionHeading
            title={path === "/orders" ? "Orders" : "MCP Access"}
            subtitle="Protected route — scheduled for R5."
          />
          <Divider />
          <Alert tone="info">
            This screen is planned for R5 and is unavailable in R3.
          </Alert>
        </Card>
      )}
    </AppShell>
  );
}

function GenieRouter({
  initialPath,
  syncHistory,
  modeBadge,
  chatExamples,
}: {
  initialPath?: AppPath;
  syncHistory: boolean;
  modeBadge?: string;
  chatExamples?: readonly ChatExamplePrompt[];
}) {
  const { session, sessionGeneration, profile, profileStatus, profileError, reloadProfile, signOut } =
    useSession();
  const [requestedPath, setRequestedPath] = useState<AppPath>(() => {
    if (initialPath) return initialPath;
    if (syncHistory && typeof window !== "undefined") {
      return normalizePathname(window.location.pathname);
    }
    return "/chat";
  });

  const navigate = useCallback(
    (next: AppPath) => {
      setRequestedPath(next);
      if (syncHistory && typeof window !== "undefined" && window.location.pathname !== next) {
        const search = window.location.search;
        window.history.pushState(null, "", `${next}${search}`);
      }
    },
    [syncHistory],
  );

  useEffect(() => {
    if (!syncHistory || typeof window === "undefined") return;
    function handlePopState() {
      setRequestedPath(normalizePathname(window.location.pathname));
    }
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [syncHistory]);

  const resolved = resolveEffectiveRoute(requestedPath, session, profileStatus, profile);

  if (resolved.kind === "loading") {
    return (
      <main className="mx-auto my-[12vh] max-w-md px-5">
        <div className="mb-5">
          <BrandWordmark />
        </div>
        <LoadingState label={resolved.label} lines={3} />
      </main>
    );
  }

  if (resolved.kind === "profileError") {
    return (
      <main className="mx-auto my-[12vh] max-w-lg px-5">
        <div className="mb-5">
          <BrandWordmark />
        </div>
        <ErrorState
          title="Could not load your profile"
          description={
            profileError?.message ??
            "Twiggy Genie cannot open ordering without verifying your dietary and delivery profile."
          }
          action={
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" size="sm" onClick={() => void reloadProfile()}>
                Retry loading profile
              </Button>
              <Button variant="secondary" size="sm" onClick={() => void signOut()}>
                Sign out
              </Button>
            </div>
          }
        />
      </main>
    );
  }

  switch (resolved.path) {
    case "/login":
      return <LoginScreen onNavigate={navigate} {...(modeBadge ? { modeBadge } : {})} />;
    case "/signup":
      return <SignupScreen onNavigate={navigate} {...(modeBadge ? { modeBadge } : {})} />;
    case "/reset":
      return <PasswordResetScreen onNavigate={navigate} {...(modeBadge ? { modeBadge } : {})} />;
    case "/verify":
      return (
        <VerificationPendingScreen
          email={
            session !== "loading" && session.state === "verificationPending" ? session.email : ""
          }
          onNavigate={navigate}
          {...(modeBadge ? { modeBadge } : {})}
        />
      );
    case "/setup":
      return <SetupScreen key={sessionGeneration} {...(modeBadge ? { modeBadge } : {})} />;
    default:
      return (
        <ProtectedWorkspace
          key={sessionGeneration}
          path={resolved.path as "/chat" | `/chat/${string}` | "/profile" | "/orders" | "/settings/mcp"}
          onNavigate={navigate}
          {...(modeBadge ? { modeBadge } : {})}
          {...(chatExamples ? { chatExamples } : {})}
        />
      );
  }
}

export function GenieApp({
  transport,
  createId,
  modeBadge,
  initialPath,
  syncHistory = true,
  chatExamples,
}: GenieAppProps) {
  return (
    <SessionProvider transport={transport} {...(createId ? { createId } : {})}>
      <GenieRouter
        syncHistory={syncHistory}
        {...(initialPath ? { initialPath } : {})}
        {...(modeBadge ? { modeBadge } : {})}
        {...(chatExamples ? { chatExamples } : {})}
      />
    </SessionProvider>
  );
}
