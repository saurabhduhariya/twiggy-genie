import { Id, type Profile, type Session } from "@twiggy/contracts";
import type { AppPath } from "./routes";

export type ProfileLoadStatus = "idle" | "loading" | "ready" | "setupRequired" | "error";

export type ResolvedView =
  | { kind: "loading"; label: string }
  | { kind: "profileError" }
  | { kind: "route"; path: AppPath };

const PUBLIC_PATHS = new Set<AppPath>(["/login", "/signup", "/reset"]);
const STATIC_PROTECTED_PATHS = new Set<AppPath>(["/chat", "/profile", "/orders", "/settings/mcp"]);

export function extractChatConversationId(path: AppPath): string | null {
  if (!path.startsWith("/chat/")) return null;
  const candidate = path.slice("/chat/".length);
  const parsed = Id.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

export function extractOrderId(path: AppPath): string | null {
  if (!path.startsWith("/orders/")) return null;
  const candidate = path.slice("/orders/".length);
  const parsed = Id.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

export function isProtectedPath(path: AppPath): boolean {
  return (
    STATIC_PROTECTED_PATHS.has(path) ||
    extractChatConversationId(path) !== null ||
    extractOrderId(path) !== null
  );
}

export function normalizePathname(pathname: string): AppPath {
  const cleaned = pathname.replace(/\/+$/, "") || "/";
  if (cleaned.startsWith("/chat/")) {
    const candidate = cleaned.slice("/chat/".length);
    const parsed = Id.safeParse(candidate);
    if (parsed.success) {
      return `/chat/${parsed.data}`;
    }
    return "/chat";
  }
  if (cleaned.startsWith("/orders/")) {
    const candidate = cleaned.slice("/orders/".length);
    const parsed = Id.safeParse(candidate);
    if (parsed.success) {
      return `/orders/${parsed.data}`;
    }
    return "/orders";
  }
  switch (cleaned) {
    case "/login":
    case "/signup":
    case "/reset":
    case "/verify":
    case "/setup":
    case "/profile":
    case "/chat":
    case "/orders":
    case "/settings/mcp":
      return cleaned;
    default:
      return "/chat";
  }
}

export function resolveEffectiveRoute(
  requestedPath: AppPath,
  sessionState: "loading" | Session,
  profileStatus: ProfileLoadStatus,
  profile: Profile | null,
): ResolvedView {
  if (sessionState === "loading") {
    return { kind: "loading", label: "Checking your session…" };
  }

  if (sessionState.state === "anonymous") {
    if (PUBLIC_PATHS.has(requestedPath)) {
      return { kind: "route", path: requestedPath };
    }
    return { kind: "route", path: "/login" };
  }

  if (sessionState.state === "verificationPending") {
    if (requestedPath === "/login") {
      return { kind: "route", path: "/login" };
    }
    return { kind: "route", path: "/verify" };
  }

  // Authenticated session
  if (profileStatus === "idle" || profileStatus === "loading") {
    return { kind: "loading", label: "Loading your dietary profile…" };
  }

  if (profileStatus === "error") {
    return { kind: "profileError" };
  }

  if (profileStatus === "setupRequired" || !profile || profile.addressId === null) {
    return { kind: "route", path: "/setup" };
  }

  if (isProtectedPath(requestedPath)) {
    return { kind: "route", path: requestedPath };
  }
  return { kind: "route", path: "/chat" };
}
