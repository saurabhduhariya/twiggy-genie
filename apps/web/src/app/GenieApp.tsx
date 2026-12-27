import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { Action, Dish, TwiggyTransport } from "@twiggy/contracts";
import { isAbortedError } from "../auth/errors";
import { LoginScreen } from "../auth/LoginScreen";
import { PasswordResetScreen } from "../auth/PasswordResetScreen";
import { SessionProvider, useSession } from "../auth/SessionContext";
import { SignupScreen } from "../auth/SignupScreen";
import { VerificationPendingScreen } from "../auth/VerificationPendingScreen";
import { CartPanel } from "../cart/CartPanel";
import { CartFeedback } from "../cart/CartFeedback";
import { formatPaiseInr } from "../cart/formatters";
import { createChatController } from "../chat/chatController";
import { ChatWorkspace, type ChatExamplePrompt } from "../chat/ChatWorkspace";
import { McpSettingsScreen } from "../mcp/McpSettingsScreen";
import {
  Alert,
  BrandWordmark,
  Button,
  Card,
  Dialog,
  Divider,
  ErrorState,
  LoadingState,
  SectionHeading,
} from "../components";
import {
  extractChatConversationId,
  extractOrderId,
  isProtectedPath,
  normalizePathname,
  resolveEffectiveRoute,
} from "../navigation/router";
import { R2_NAV_ITEMS, type AppPath } from "../navigation/routes";
import { ProfileScreen } from "../profile/ProfileScreen";
import { SetupScreen } from "../profile/SetupScreen";
import { OrdersScreen } from "../orders/OrdersScreen";
import { OrderDetailScreen } from "../orders/OrderDetailScreen";
import { createOrderTrackerRegistry } from "../orders/orderTracker";
import { AppShell } from "./AppShell";

type GenieAppProps = {
  transport: TwiggyTransport;
  createId?: () => string;
  modeBadge?: string;
  initialPath?: AppPath;
  syncHistory?: boolean;
  chatExamples?: readonly ChatExamplePrompt[];
  now?: () => number;
};

function ProtectedWorkspace({
  path,
  onNavigate,
  modeBadge,
  chatExamples,
  now = Date.now,
}: {
  path:
    | "/chat"
    | `/chat/${string}`
    | "/profile"
    | "/orders"
    | `/orders/${string}`
    | "/settings/mcp";
  onNavigate: (next: AppPath) => void;
  modeBadge?: string;
  chatExamples?: readonly ChatExamplePrompt[];
  now?: () => number;
}) {
  const {
    profile,
    addresses,
    cart: sessionCart,
    loadCart,
    resetCart,
    signOut,
    sessionGeneration,
    transport,
    createId,
    previewInvalidationCount,
    applyCartSnapshot,
  } = useSession();

  const [requestedReview, setRequestedReview] = useState<string | null>(null);
  const [cartBusy, setCartBusy] = useState(true);
  const [editingRequest, setEditingRequest] = useState(0);
  const [cartNotice, setCartNotice] = useState("");
  const [affectedDish, setAffectedDish] = useState<string | null>(null);
  const initialRead = useRef(false);
  useLayoutEffect(() => {
    if (initialRead.current) return;
    initialRead.current = true;
    void loadCart()
      .catch((err) => {
        if (!isAbortedError(err))
          setCartError("Could not load your saved cart. Open the cart to refresh.");
      })
      .finally(() => setCartBusy(false));
  }, [loadCart]);
  const [cartError, setCartError] = useState<string | null>(null);
  const [cartResetBusy, setCartResetBusy] = useState(false);
  const [cartResetVersion, setCartResetVersion] = useState<number | null>(null);
  const [cartResetNeedsRefresh, setCartResetNeedsRefresh] = useState(false);
  const [cartResetFeedback, setCartResetFeedback] = useState<{
    source: "cart" | "profile";
    tone: "success" | "error";
    message: string;
  } | null>(null);
  const [signOutBusy, setSignOutBusy] = useState(false);
  const closeCartReset = useCallback(() => setCartResetVersion(null), []);

  const pathRef = useRef(path);
  pathRef.current = path;
  const onNavigateRef = useRef(onNavigate);
  onNavigateRef.current = onNavigate;

  const orderTracker = useMemo(() => createOrderTrackerRegistry({ transport }), [transport]);

  useEffect(() => () => orderTracker.dispose(), [orderTracker]);

  const chatController = useMemo(
    () =>
      createChatController({
        transport,
        createId,
        sessionGeneration,
        onCartSnapshot: applyCartSnapshot,
        onOrderSnapshot: (order, generation) => {
          if (generation === sessionGeneration) {
            orderTracker.applyAuthoritativeOrder(order);
          }
        },
        onConversationId: (nextConvId) => {
          const target: AppPath = `/chat/${nextConvId}`;
          if (pathRef.current === "/chat" || pathRef.current.startsWith("/chat/")) {
            if (pathRef.current !== target) {
              onNavigateRef.current(target);
            }
          }
        },
      }),
    [transport, createId, sessionGeneration, applyCartSnapshot, orderTracker],
  );

  const chat = useSyncExternalStore(
    chatController.subscribe,
    chatController.getSnapshot,
    chatController.getSnapshot,
  );

  const prevInvalidationRef = useRef(previewInvalidationCount);
  useEffect(() => {
    if (previewInvalidationCount !== prevInvalidationRef.current) {
      prevInvalidationRef.current = previewInvalidationCount;
      const current = chatController.getSnapshot();
      chatController.invalidatePendingPrompt(
        "Your profile or delivery address changed. Request a fresh review before approving.",
      );
      if (current.latestCart || sessionCart) {
        setCartBusy(true);
        setCartError(null);
        void (async () => {
          try {
            const snapshot = await loadCart();
            chatController.syncExternalCart(snapshot);
            const latest = chatController.getSnapshot();
            if (
              current.prompt &&
              current.conversationId &&
              latest.conversationId === current.conversationId &&
              latest.version === current.version &&
              latest.status === "idle"
            ) {
              await chatController.restoreConversation(current.conversationId);
            }
          } catch (err) {
            if (!isAbortedError(err)) {
              setCartError("Could not refresh your cart after saving preferences.");
            }
          } finally {
            setCartBusy(false);
          }
        })();
      }
    }
  }, [previewInvalidationCount, chatController, sessionCart, loadCart]);

  useEffect(() => {
    chatController.syncExternalCart(sessionCart);
  }, [sessionCart, chatController]);

  useEffect(() => {
    return () => {
      chatController.dispose();
    };
  }, [chatController]);

  const activeAddress = addresses.find((a) => a.id === profile?.addressId) ?? null;
  const locationLabel = activeAddress?.city ?? "Saved address";
  const locationDetail = activeAddress?.label;
  const conversationId = extractChatConversationId(path);
  const orderId = extractOrderId(path);
  const isChatPath = path === "/chat" || conversationId !== null;

  useEffect(() => {
    if (!isChatPath || requestedReview !== chat.prompt?.ref) setRequestedReview(null);
  }, [isChatPath, requestedReview, chat.prompt?.ref]);

  const effectiveCart = chat.latestCart ?? sessionCart;
  const traces = chat.activeTurn ? chat.activeTurn.traces : chat.turns.at(-1)?.traces;
  const editTool = traces?.findLast(
    (t) =>
      t.status === "succeeded" &&
      (t.tool === "add_to_cart" || t.tool === "swap_cart_item" || t.tool === "update_cart_item"),
  )?.tool;
  const cartAction =
    chat.lastActionKind ??
    (editTool === "add_to_cart"
      ? "select"
      : editTool === "swap_cart_item"
        ? "swap"
        : editTool === "update_cart_item"
          ? "setQuantity"
          : null);
  const itemCount = effectiveCart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0;
  const totalLabel = effectiveCart ? formatPaiseInr(effectiveCart.totalPaise) : "₹0";

  const chatBusy =
    chat.status === "streaming" || chat.status === "recovering" || chat.activeTurn !== null;
  useEffect(() => {
    if (chatBusy) {
      setCartNotice("");
      setCartError(null);
    }
  }, [chatBusy]);
  const chatUncertain = chat.status === "unknown";
  const cartResetDisabled =
    cartBusy || cartResetBusy || chatBusy || chatUncertain || cartResetNeedsRefresh;
  const quantityStatus =
    chat.lastActionKind === "setQuantity"
      ? chatUncertain
        ? "uncertain"
        : chatBusy
          ? "updating"
          : null
      : null;
  const hasActiveReview =
    (chat.chatState === "Review" && chat.prompt?.kind === "first") ||
    (chat.chatState === "Extra" && chat.prompt?.kind === "extra");

  const swapCandidates: Dish[] =
    chat.prompt?.kind === "recommend" && chat.prompt.cartVersion === effectiveCart?.version
      ? chat.prompt.candidates.map((c) => c.dish)
      : [];

  async function handleLoadCart() {
    if (cartBusy || cartResetBusy || chatBusy) return;
    setCartBusy(true);
    setCartError(null);
    setCartNotice("");
    try {
      const snapshot = await loadCart();
      if (snapshot) {
        const units = snapshot.items.reduce((sum, line) => sum + line.quantity, 0);
        setCartNotice(
          effectiveCart?.id === snapshot.id && effectiveCart.version === snapshot.version
            ? "Up to date"
            : `Cart updated · ${units} ${units === 1 ? "item" : "items"} · ${formatPaiseInr(snapshot.totalPaise)}`,
        );
      }
      setCartResetNeedsRefresh(false);
      setCartResetFeedback(null);
    } catch (err) {
      if (isAbortedError(err)) return;
      setCartError("Could not refresh your cart.");
    } finally {
      setCartBusy(false);
    }
  }

  async function handleCartAction(action: Action, label: string) {
    if (cartBusy || cartResetBusy) return;
    setCartError(null);
    setCartResetFeedback(null);
    setAffectedDish(
      action.kind === "setQuantity"
        ? action.dishId
        : action.kind === "swap"
          ? action.fromDishId
          : null,
    );
    setCartNotice("");
    if (!isChatPath && action.kind !== "setQuantity") {
      onNavigate(chat.conversationId ? `/chat/${chat.conversationId}` : "/chat");
    }
    const result = await chatController.sendAction(action, { label });
    if (!result.ok && result.error) {
      setCartError(result.error);
    } else if (action.kind === "review") {
      const current = chatController.getSnapshot();
      if (
        result.ok &&
        current.chatState === "Review" &&
        current.prompt?.kind === "first" &&
        current.prompt.preview.cart.version === action.cartVersion &&
        current.prompt.ref !== chat.prompt?.ref
      ) {
        setRequestedReview(current.prompt.ref);
      } else {
        setCartError(
          current.lastError?.message ?? "Review unavailable. Check the current cart and try again.",
        );
      }
    } else if (action.kind === "setQuantity") {
      showQuantityError();
    }
  }

  function showQuantityError() {
    const current = chatController.getSnapshot();
    if (current.status === "unknown" || !current.lastError) return;
    const currentBudget = current.latestCart?.budgetPaise ?? null;
    const cap =
      currentBudget === null ? "order budget" : `${formatPaiseInr(currentBudget)} cart cap`;
    setCartError(
      current.lastError.code === "BUDGET_EXCEEDED"
        ? `Quantity unchanged. That quantity exceeds the ${cap}. Try a smaller quantity or adjust your budget.`
        : current.lastError.message,
    );
  }

  async function handleReconcileQuantity() {
    setCartError(null);
    await chatController.reconcile();
    showQuantityError();
  }

  async function handleResetCart(version: number, source: "cart" | "profile") {
    if (cartResetDisabled || effectiveCart?.version !== version) return;
    setCartResetVersion(null);
    setCartResetFeedback(null);
    setCartError(null);
    setCartNotice("");
    setCartResetBusy(true);
    try {
      const snapshot = await resetCart(version);
      chatController.syncExternalCart(snapshot);
      if (chat.conversationId && chat.prompt) {
        await chatController.restoreConversation(chat.conversationId);
      }
      setCartResetFeedback({
        source,
        tone: "success",
        message: "Cart cleared. Ask Genie for dishes to start a new order.",
      });
    } catch (err) {
      if (isAbortedError(err)) return;
      setCartResetFeedback({
        source,
        tone: "error",
        message:
          "Could not confirm the cart was cleared. Check your current cart before trying again.",
      });
      try {
        chatController.syncExternalCart(await loadCart());
      } catch {
        setCartResetNeedsRefresh(true);
      }
    } finally {
      setCartResetBusy(false);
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

  const merchant = [...chat.turns]
    .reverse()
    .flatMap(({ promptSnapshot: prompt }) =>
      prompt?.kind === "recommend"
        ? prompt.candidates.map((c) => c.restaurant)
        : prompt?.kind === "first" || prompt?.kind === "extra"
          ? [prompt.restaurant]
          : [],
    )
    .find((r) => r.id === effectiveCart?.restaurantId);
  const cartPanel = (onContinue: () => void) => (
    <CartPanel
      merchantName={merchant?.name ?? null}
      notice={cartNotice}
      affectedDish={affectedDish}
      onContinue={onContinue}
      cart={effectiveCart}
      profile={profile}
      hasActiveConversation={chat.conversationId !== null && chat.version !== null}
      chatBusy={chatBusy || cartResetBusy}
      chatUncertain={chatUncertain}
      hasActiveReview={hasActiveReview}
      cartRefreshing={cartBusy}
      cartError={cartError}
      clearCartDisabled={cartResetDisabled}
      clearCartBusy={cartResetBusy}
      clearCartFeedback={cartResetFeedback?.source === "cart" ? cartResetFeedback : null}
      quantityStatus={quantityStatus}
      pendingSwap={chat.activeTurn?.action?.kind === "swap" ? chat.activeTurn.action : null}
      swapCandidates={swapCandidates}
      onRefreshCart={() => void handleLoadCart()}
      onClearCart={(version) => void handleResetCart(version, "cart")}
      onReconcileQuantity={() => void handleReconcileQuantity()}
      onAction={(action, label) => void handleCartAction(action, label)}
    />
  );

  const activeRoute =
    path === "/profile"
      ? "profile"
      : path === "/orders" || path.startsWith("/orders/")
        ? "orders"
        : path === "/settings/mcp"
          ? "mcp"
          : "chat";

  const orderBudget = effectiveCart?.limits.maxTotal;
  const cartSettings = (
    <>
      {cartResetFeedback?.source === "profile" && (
        <Alert tone={cartResetFeedback.tone}>{cartResetFeedback.message}</Alert>
      )}
      {effectiveCart && orderBudget !== undefined && (
        <Card as="section" tone="elevated" aria-label="Current cart settings">
          <SectionHeading title="Current cart" />
          <p className="my-3 text-sm text-[var(--color-ink-secondary)]">
            This cart has a saved order limit of {formatPaiseInr(Math.round(orderBudget * 100))}.
          </p>
          <Button
            size="sm"
            variant="secondary"
            loading={cartResetBusy}
            loadingLabel="Clearing cart…"
            disabled={cartResetDisabled}
            onClick={() => setCartResetVersion(effectiveCart.version)}
          >
            Start a new cart
          </Button>
          <Dialog
            open={cartResetVersion === effectiveCart.version}
            onClose={closeCartReset}
            title="Start a new cart?"
            footer={
              <>
                <Button size="sm" variant="secondary" onClick={closeCartReset}>
                  Keep cart
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={cartResetDisabled}
                  onClick={() => {
                    if (cartResetVersion !== null)
                      void handleResetCart(cartResetVersion, "profile");
                  }}
                >
                  Clear cart and start over
                </Button>
              </>
            }
          >
            <p className="text-sm text-[var(--color-ink-secondary)]">
              This removes the current items and the limits saved for this order. Your profile
              preferences still apply.
            </p>
          </Dialog>
        </Card>
      )}
    </>
  );

  return (
    <CartFeedback
      cart={effectiveCart}
      action={cartBusy || cartResetBusy || chat.restoring || chat.lastError ? null : cartAction}
    >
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
        cartSummary={effectiveCart ? { itemCount, totalLabel } : null}
        reviewing={hasActiveReview}
        editingRequest={editingRequest}
        reviewRef={
          isChatPath && hasActiveReview && requestedReview === chat.prompt?.ref
            ? requestedReview
            : null
        }
        cartPanel={cartPanel}
      >
        {path === "/profile" ? (
          <ProfileScreen
            reviewChanged={!!chat.promptInvalidatedReason}
            cartSettings={cartSettings}
          />
        ) : isChatPath ? (
          <ChatWorkspace
            controller={chatController}
            city={activeAddress?.city ?? null}
            onEditCart={() => setEditingRequest((n) => n + 1)}
            initialCartError={!effectiveCart ? cartError : null}
            orderTracker={orderTracker}
            onNavigate={onNavigate}
            initialConversationId={conversationId}
            cartChanging={cartResetBusy || cartBusy}
            now={now}
            {...(chatExamples ? { examples: chatExamples } : {})}
          />
        ) : path === "/orders" ? (
          <OrdersScreen onNavigate={onNavigate} />
        ) : orderId ? (
          <OrderDetailScreen
            orderId={orderId}
            tracker={orderTracker}
            chatController={chatController}
            onNavigate={onNavigate}
          />
        ) : path === "/settings/mcp" ? (
          <McpSettingsScreen onNavigate={onNavigate} now={now} />
        ) : (
          <Card as="section">
            <SectionHeading title="Page not found" subtitle="This protected page is unavailable." />
            <Divider />
            <Alert tone="info">Return to Genie or your orders to continue.</Alert>
          </Card>
        )}
      </AppShell>
    </CartFeedback>
  );
}

function GenieRouter({
  initialPath,
  syncHistory,
  modeBadge,
  chatExamples,
  now,
}: {
  initialPath?: AppPath;
  syncHistory: boolean;
  modeBadge?: string;
  chatExamples?: readonly ChatExamplePrompt[];
  now?: () => number;
}) {
  const {
    session,
    sessionGeneration,
    profile,
    profileStatus,
    profileError,
    reloadProfile,
    signOut,
  } = useSession();
  const [requestedPath, setRequestedPath] = useState<AppPath>(() => {
    if (initialPath) return initialPath;
    if (syncHistory && typeof window !== "undefined") {
      return normalizePathname(window.location.pathname);
    }
    return "/chat";
  });

  // An in-flight turn may have already published its URL when the account changes.
  // Retain initial deep links, but never restore the previous account's resource.
  const owner = useRef<number | null>(null);
  const switched = owner.current !== null && owner.current !== sessionGeneration;
  const route =
    switched && extractChatConversationId(requestedPath)
      ? "/chat"
      : switched && extractOrderId(requestedPath)
        ? "/orders"
        : requestedPath;
  useLayoutEffect(() => {
    if (route !== requestedPath) {
      setRequestedPath(route);
      if (syncHistory) window.history.replaceState(null, "", route + window.location.search);
    }
    owner.current =
      session !== "loading" && session.state === "authenticated" ? sessionGeneration : null;
  }, [requestedPath, route, session, sessionGeneration, syncHistory]);

  const restoreY = useRef<number | null>(null);
  const navigate = useCallback(
    (next: AppPath) => {
      restoreY.current = null;
      if (syncHistory && window.location.pathname !== next) {
        const { history, location } = window;
        history.replaceState({ ...history.state, scrollY: window.scrollY }, "");
        history.pushState(null, "", next + location.search);
      }
      setRequestedPath(next);
    },
    [syncHistory],
  );

  useEffect(() => {
    if (!syncHistory) return;
    const original = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    function handlePopState(event: PopStateEvent) {
      restoreY.current = typeof event.state?.scrollY === "number" ? event.state.scrollY : 0;
      setRequestedPath(normalizePathname(window.location.pathname));
    }
    window.addEventListener("popstate", handlePopState);
    return () => {
      window.history.scrollRestoration = original;
      window.removeEventListener("popstate", handlePopState);
    };
  }, [syncHistory]);

  const resolved = resolveEffectiveRoute(route, session, profileStatus, profile);
  // Publishing the first conversation ID does not open another screen.
  const screen =
    resolved.kind === "route" && extractChatConversationId(resolved.path)
      ? "/chat"
      : resolved.kind === "route"
        ? resolved.path
        : resolved.kind;
  useLayoutEffect(() => {
    if (screen === "loading") return;
    const top = restoreY.current ?? 0;
    restoreY.current = null;
    if (!top) {
      const heading = document.querySelector<HTMLElement>("main h1, main [data-page-title]");
      if (heading) {
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
      }
    }
    window.scrollTo(0, top);
    if (window.scrollY >= top) return;
    // Orders can mount as a short skeleton. Stop restoring on user input.
    const observer = new ResizeObserver(() => {
      window.scrollTo(0, top);
      if (window.scrollY >= top) stop();
    });
    const events = ["wheel", "touchstart", "keydown", "pointerdown"];
    function stop() {
      observer.disconnect();
      for (const event of events) window.removeEventListener(event, stop);
    }
    observer.observe(document.body);
    for (const event of events) window.addEventListener(event, stop);
    return stop;
  }, [screen]);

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
      return (
        <LoginScreen
          destination={
            requestedPath.startsWith("/orders")
              ? "your orders"
              : requestedPath === "/settings/mcp"
                ? "connect an assistant"
                : requestedPath === "/profile"
                  ? "your profile"
                  : "Twiggy Genie"
          }
          onNavigate={(path) =>
            navigate(path === "/chat" && isProtectedPath(requestedPath) ? requestedPath : path)
          }
          {...(modeBadge ? { modeBadge } : {})}
        />
      );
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
          path={
            resolved.path as
              | "/chat"
              | `/chat/${string}`
              | "/profile"
              | "/orders"
              | `/orders/${string}`
              | "/settings/mcp"
          }
          onNavigate={navigate}
          {...(modeBadge ? { modeBadge } : {})}
          {...(chatExamples ? { chatExamples } : {})}
          {...(now ? { now } : {})}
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
  now,
}: GenieAppProps) {
  return (
    <SessionProvider transport={transport} {...(createId ? { createId } : {})}>
      <GenieRouter
        syncHistory={syncHistory}
        {...(initialPath ? { initialPath } : {})}
        {...(modeBadge ? { modeBadge } : {})}
        {...(chatExamples ? { chatExamples } : {})}
        {...(now ? { now } : {})}
      />
    </SessionProvider>
  );
}
