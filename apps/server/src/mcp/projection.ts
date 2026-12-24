import type { Address } from "../http/contracts.ts";

// The caller supplies validated HTTP projections. Never pass a database row here.
export function snakeCase(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(snakeCase);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`),
      snakeCase(entry),
    ]),
  );
}

export function deliverySummary({ city, simulated }: Address) {
  return { city, simulated };
}
