import { HttpError } from "./errors.ts";

// Single-process token bucket with a burst of 60 per key.
// Fully replenished entries can be discarded without increasing their allowance.
export function requestRateLimit(requestsPerMinute: number) {
  const buckets = new Map<string, { remaining: number; updated: number }>();
  return (key: string) => {
    const now = Date.now();
    const capacity = 60;
    const refillPerMs = requestsPerMinute / 60_000;
    let bucket = buckets.get(key);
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
      buckets.set(key, bucket);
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
