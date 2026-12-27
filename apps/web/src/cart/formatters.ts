import type { Candidate } from "@twiggy/contracts";

export function formatVegType(type: Candidate["dish"]["vegType"]) {
  return { veg: "Vegetarian", egg: "Eggetarian", nonveg: "Non-vegetarian" }[type];
}

export function formatPaiseInr(paise: number): string {
  const rupees = paise / 100;
  const isWhole = Number.isInteger(rupees);
  return `₹${rupees.toLocaleString("en-IN", {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatExpiryStatus(
  expiresAt: string,
  nowMs: number,
): {
  expired: boolean;
  label: string;
} {
  const expiresMs = Date.parse(expiresAt);
  if (!Number.isFinite(expiresMs)) {
    return { expired: true, label: "Expiry unavailable" };
  }
  const diffSec = Math.floor((expiresMs - nowMs) / 1000);
  if (diffSec <= 0) {
    return { expired: true, label: "Preview expired" };
  }
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return { expired: false, label: `Expires in ${hrs}h ${remMins}m` };
  }
  return {
    expired: false,
    label: `Expires in ${mins}:${String(secs).padStart(2, "0")}`,
  };
}
