# Persistent simulator

```mermaid
stateDiagram-v2
  [*] --> PLACED
  PLACED --> ACCEPTED
  ACCEPTED --> PREPARING
  PREPARING --> OUT_FOR_DELIVERY
  OUT_FOR_DELIVERY --> DELIVERED
  PLACED --> CANCELLED
  ACCEPTED --> CANCELLED
  CANCELLED --> [*]
  DELIVERED --> [*]
```

Only these edges. Placement writes seq 1 at DB time. Freeze duration_seconds = eta_minutes × 60 normally or 60 seconds total in explicitly labeled demo mode. Show original simulated ETA separately. Milestones at ceil(10%, 25%, 70%, 100% of duration) from placed_at. No client clock, request overrides or random delays.

On startup and every second select due orders ordered by next_due,id in batches of 50 FOR UPDATE SKIP LOCKED. Under lock derive all elapsed edges using one current DB time. For each insert immutable next seq with occurred_at scheduled instant and recorded_at now, compare current status before updating and advancing next_due. One transaction per batch, rollback on conflicts and reload. Repeat until caught up, back off on DB errors. Terminal due NULL. Unique events prevent duplicate publication. Inject Clock for tests, use database time in production.

Cancel locks owned order and advances due edges first, even if cancellation must then return TOO_LATE (commit catch-up). Before PREPARING append CANCELLED at current time, clear due. Repeated cancellation succeeds without new event. Worker and cancel cannot both win. No reopening or automatic cart restoration.

Authenticated fetch SSE loads owner before headers, text/event-stream, no-cache/no-transform, disable buffering/compression. Send events in seq order after Last-Event-ID (default 0), id = seq, event = status. Poll durable rows every 1s while subscribed, heartbeat comments every 15s. Coalesce listeners per order if needed. Recheck authorization on polling, close on revocation/expiry, terminal, disconnect or backpressure timeout. Client deduplicates seq, detects gaps, reconnects with cursor and exponential 1–30s delay, refreshes bearer and falls back to GET every 5s while offline from stream. No bearer query parameters. G3 renders changes in chat.
