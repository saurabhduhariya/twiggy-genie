import { HttpError } from "./errors.ts";

// Single-process token bucket: 120 requests/minute with a burst of 60 per IP.
// Fully replenished entries can be discarded without increasing their allowance.
export function evaluationRateLimit() {
  const buckets = new Map<string, { remaining: number; updated: number }>();
  return (ip: string) => {
    const now = Date.now();
    const capacity = 60;
    const refillPerMs = 120 / 60_000;
    let bucket = buckets.get(ip);
    if (!bucket) {
      if (buckets.size >= 10_000) {
        for (const [key, value] of buckets) {
          if (value.remaining + (now - value.updated) * refillPerMs >= capacity)
            buckets.delete(key);
        }
      }
      if (buckets.size >= 10_000)
        throw new HttpError(429, "RATE_LIMITED", "Too many requests", true);
      bucket = { remaining: capacity, updated: now };
      buckets.set(ip, bucket);
    }
    bucket.remaining = Math.min(
      capacity,
      bucket.remaining + Math.max(0, now - bucket.updated) * refillPerMs,
    );
    bucket.updated = Math.max(now, bucket.updated);
    if (bucket.remaining < 1) throw new HttpError(429, "RATE_LIMITED", "Too many requests", true);
    bucket.remaining--;
  };
}
