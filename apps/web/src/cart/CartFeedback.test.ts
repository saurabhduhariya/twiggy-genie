import { describe, it, expect } from "vitest";
import { empty, one, six, idli } from "@twiggy/contracts/fixtures";
import { cartChange } from "./CartFeedback";

describe("cart feedback", () => {
  it("uses the actual returned line for adds, swaps and quantity changes", () => {
    expect(cartChange(empty, one, "select")).toMatchObject({
      name: one.items[0]?.dish.name,
      quantity: 1,
      total: 34300,
      previousAmount: null,
    });
    const swapped = {
      ...one,
      version: 2,
      items: [{ dish: idli, quantity: 1, linePaise: idli.pricePaise }],
      totalPaise: idli.pricePaise,
    };
    expect(cartChange(one, swapped, "swap")).toMatchObject({
      dishId: idli.id,
      total: idli.pricePaise,
      previousAmount: null,
    });
    expect(cartChange(one, { ...six, version: 2 }, "setQuantity")).toMatchObject({
      quantity: 6,
      previousAmount: 34300,
      total: 205800,
    });
  });
  it("skips initial reads, unchanged or older versions, unrelated carts and rejected edits", () => {
    expect(cartChange(null, one, "select")).toBeNull();
    expect(cartChange(empty, one, null)).toBeNull();
    expect(cartChange(one, six, "setQuantity")).toBeNull();
    expect(cartChange({ ...one, version: 3 }, six, "setQuantity")).toBeNull();
    expect(
      cartChange(one, { ...six, id: crypto.randomUUID(), version: 2 }, "setQuantity"),
    ).toBeNull();
    expect(cartChange(one, { ...one, version: 2 }, "setQuantity")).toBeNull();
  });
});
