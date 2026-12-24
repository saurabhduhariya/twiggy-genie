import type { Provider, Proposal } from "../../../apps/server/src/genie/provider.ts";
import type { Catalogue } from "../../catalogue/src/index.ts";

function span(text: string, value: string): Proposal["dish"] {
  const start = text.toLowerCase().indexOf(value.toLowerCase());
  return start < 0
    ? null
    : { start, end: start + value.length, text: text.slice(start, start + value.length) };
}

// The fixture sees only the newest text, public catalogue vocabulary and the provider interface.
export function scriptedProvider(catalogue: Catalogue): Provider {
  const cuisines = [...new Set(catalogue.restaurants.map((row) => row.cuisine))];
  const names = [...new Set(catalogue.dishes.map((row) => row.name.toLowerCase()))];
  return {
    async interpret(text) {
      const lower = text.toLowerCase();
      const restaurant = /\bfrom ([^,!.?]+?)(?=\s+(?:under|within|without)\b|[,!.?]|$)/i.exec(
        text,
      )?.[1];
      const words = lower.match(/[a-z]+/g) ?? [];
      const phrases = words
        .flatMap((_, index) =>
          [2, 3, 4].map((length) => words.slice(index, index + length).join(" ")),
        )
        .sort((a, b) => b.length - a.length);
      const namedDish = phrases.find(
        (phrase) =>
          phrase.includes(" ") && names.some((name) => ` ${name} `.includes(` ${phrase} `)),
      );
      const explicit =
        /^(?:order|add|buy) (?:\d+ )?(.+?)(?= (?:from|under|for|without)\b|[,.!?]|$)/i.exec(
          text,
        )?.[1];
      const dish = explicit && !/^(?:something|anything)\b/i.test(explicit) ? explicit : namedDish;
      const cuisine =
        cuisines.find((value) => lower.includes(value.toLowerCase())) ??
        (/\bdessert\b/i.test(text) ? "dessert" : undefined);
      const intent = /^(?:make|set|change)\b/i.test(text)
        ? "quantity"
        : /^(?:order|add|buy)\b/i.test(text)
          ? "order"
          : /^(?:something|anything)\s+\w+[.!?]?$/i.test(text)
            ? "clarify"
            : "browse";
      return {
        intent,
        dish: dish ? span(text, dish) : null,
        restaurant: restaurant ? span(text, restaurant) : null,
        cuisine: cuisine ? span(text, cuisine) : null,
        preference: "none",
      } satisfies Proposal;
    },
    async compose() {
      return { lead: "options", preferredIndex: null };
    },
  };
}
