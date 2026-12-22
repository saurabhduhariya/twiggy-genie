export type AppRouteId = "chat" | "orders" | "profile" | "mcp";

export type ChatConversationPath = `/chat/${string}`;
export type OrderDetailPath = `/orders/${string}`;

export type AppPath =
  | "/login"
  | "/signup"
  | "/reset"
  | "/verify"
  | "/setup"
  | "/profile"
  | "/chat"
  | ChatConversationPath
  | "/orders"
  | OrderDetailPath
  | "/settings/mcp";

export type NavItem = {
  id: AppRouteId;
  path: AppPath;
  label: string;
  available: boolean;
  plannedPhase?: string;
};

export const PRIMARY_NAV_ITEMS: readonly NavItem[] = [
  { id: "chat", path: "/chat", label: "Genie", available: true },
  { id: "orders", path: "/orders", label: "Orders", available: false, plannedPhase: "R5" },
  { id: "profile", path: "/profile", label: "Profile", available: false, plannedPhase: "R2" },
  { id: "mcp", path: "/settings/mcp", label: "MCP Access", available: false, plannedPhase: "R5" },
] as const;

export const R2_NAV_ITEMS: readonly NavItem[] = [
  { id: "chat", path: "/chat", label: "Genie", available: true },
  { id: "profile", path: "/profile", label: "Profile", available: true },
  { id: "orders", path: "/orders", label: "Orders", available: true },
  { id: "mcp", path: "/settings/mcp", label: "MCP Access", available: true },
] as const;
