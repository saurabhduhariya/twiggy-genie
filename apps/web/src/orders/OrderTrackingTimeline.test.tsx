import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { placed } from "@twiggy/contracts/fixtures";
import { OrderTrackingTimeline } from "./OrderTrackingTimeline";

describe("order tracking timeline controls", () => {
  it("labels a disconnected action as a live-update reconnect", () => {
    const html = renderToStaticMarkup(
      <OrderTrackingTimeline
        snapshot={{
          orderId: placed.id,
          order: placed,
          connection: "disconnected",
          lastSeq: 1,
          events: placed.events,
          errorMessage: null,
          notice: "Live updates are interrupted.",
          reconnectAttempt: 6,
        }}
        onRefresh={() => {}}
      />,
    );

    expect(html).toContain("Reconnect updates");
    expect(html).toContain("Disconnected (polling)");
    expect(html).toContain("Live updates are interrupted.");
  });

  it("keeps ordinary status refresh separate from a live reconnect", () => {
    const html = renderToStaticMarkup(
      <OrderTrackingTimeline
        snapshot={{
          orderId: placed.id,
          order: placed,
          connection: "connected",
          lastSeq: 1,
          events: placed.events,
          errorMessage: null,
          notice: null,
          reconnectAttempt: 0,
        }}
        onRefresh={() => {}}
      />,
    );

    expect(html).toContain("Refresh status");
    expect(html).not.toContain("Reconnect updates");
  });
});
