export type AppRouteId = "chat" | "orders" | "profile" | "mcp";

export type NavItem = {
  id: AppRouteId;
  path: string;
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
