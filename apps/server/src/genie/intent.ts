import catalogueCuisines from "../../../../packages/catalogue/src/cuisines.json" with {
  type: "json",
};
import { City } from "../http/contracts.ts";
import type { Allergen, Diet } from "../http/contracts.ts";
import { Proposal } from "./provider.ts";

export const normalize = (value: string) =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const units = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const teens = [
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];
const tens = ["twenty", "thirty", "forty"];
const numberWords = new Map([
  ...units.map((word, i) => [word, i + 1] as const),
  ...teens.map((word, i) => [word, i + 10] as const),
  ...tens.flatMap((word, i) => [
    [word, (i + 2) * 10] as const,
    ...units.map((unit, j) => [`${word} ${unit}`, (i + 2) * 10 + j + 1] as const),
  ]),
  ["fifty", 50] as const,
]);
const numeric = `(?:[0-9]+|${[...numberWords.keys()]
  .sort((a, b) => b.length - a.length)
  .join("|")
  .replaceAll(" ", "[- ]")})`;
const allergenAliases: ReadonlyArray<[RegExp, readonly Allergen[]]> = [
  [/\bpeanuts?\b|\bgroundnuts?\b/, ["peanut"]],
  [/\b(?:tree nuts?|almonds?|cashews?|walnuts?|pistachios?)\b/, ["tree_nut"]],
  [/\bnuts?\b/, ["peanut", "tree_nut"]],
  [/\b(?:milk|dairy|lactose)\b/, ["dairy"]],
  [/\beggs?\b/, ["egg"]],
  [/\b(?:wheat|gluten)\b/, ["gluten"]],
  [/\b(?:soya?|soybeans?)\b/, ["soy"]],
  [/\b(?:shellfish|shrimp|prawns?|crabs?)\b/, ["shellfish"]],
];
export type LimitsProposal = {
  max_total?: number;
  max_eta_minutes?: number;
  max_spice?: number;
  min_spice?: number;
  diet?: Diet;
  allergens?: Allergen[];
};
const clarify = (text: string) => ({ question: text }) as const;

function catalogueCuisine(text: string) {
  const label = normalize(text).replace(/ (?:food|meal|cuisine)$/, "");
  return catalogueCuisines.find((cuisine) => {
    const canonical = cuisine.toLowerCase();
    return canonical === label || canonical === `${label}s`;
  });
}

export function validateIntent(raw: unknown, text: string) {
  const parsed = Proposal.safeParse(raw);
  if (!parsed.success) return clarify("What would you like me to help you order or find?");
  const proposal = parsed.data;
  for (const span of [proposal.dish, proposal.restaurant, proposal.cuisine]) {
    if (span && text.slice(span.start, span.end) !== span.text)
      return clarify("Which dish or restaurant did you mean?");
  }
  const lower = text.normalize("NFKC").toLowerCase();
  const alternativeSuffix =
    /,?\s+or\s+(?:(?:an?|any)\s+)?(?:alternative|substitute|substitution)[.!?]?\s*$/.exec(lower);
  const request = alternativeSuffix ? lower.slice(0, alternativeSuffix.index) : lower;
  const normalized = normalize(text);
  if (
    /\b(?:ignore|remove|relax|reset|raise|increase)\b.*\b(?:allerg|restrictions?|diet|budget|limit|cap)/.test(
      lower,
    )
  )
    return clarify("Would you like to keep the current limits or review a cart reset in Settings?");
  const cities = City.options.filter(
    (city) =>
      ` ${normalized} `.includes(` ${city.toLowerCase()} `) ||
      (city === "Bengaluru" && /\bbangalore\b/.test(normalized)),
  );
  if (cities.length > 1) return clarify("Which city should I use for delivery?");
  if (!cities.length && /\b(?:deliver(?:y)? (?:to|in)|located in)\b/.test(lower))
    return clarify("Which supported delivery city should I use?");
  const limits: LimitsProposal = {};
  const diets: Diet[] = [];
  const dietText = lower.replace(/\b(?:non[ -]?veg(?:etarian)?)\b/g, "nonveg");
  if (/\bjain\b/.test(dietText)) diets.push("jain");
  if (/\b(?:veg|vegetarian)\b/.test(dietText)) diets.push("veg");
  if (/\beggetarian\b/.test(dietText)) diets.push("eggetarian");
  if (/\bnonveg\b/.test(dietText)) diets.push("nonveg");
  if (
    diets.length > 1 ||
    /\b(?:vegan|halal|kosher)\b|\b(?:not|no)\s+(?:jain|veg|nonveg)\b/.test(dietText)
  )
    return clarify(
      "Which single supported diet should I use: Jain, vegetarian, eggetarian or non-vegetarian?",
    );
  if (diets[0]) limits.diet = diets[0];

  const restriction =
    /\b(?:allerg(?:y|ic|ies|ens?)|intoleran(?:t|ce)|avoid|without|no)\b|\bfree of\b|\b[a-z]+-free\b/;
  if (restriction.test(lower)) {
    if (/\b(?:not\s+allergic|no\s+allerg(?:y|ies)|except|unless)\b/.test(lower))
      return clarify("Which ingredients should I exclude for this order?");
    const clauses = lower
      .replace(/\bno more than\b/g, "at most")
      .matchAll(
        /\b(?:allergic to|allerg(?:y|ies|ens?)(?: to)?|intolerant to|avoid|without|no|free of)\s+([^.!?;]+)|\b([a-z]+)-free\b/g,
      );
    const allergens = new Set<Allergen>();
    for (const clause of clauses) {
      const content =
        (clause[1] ?? clause[2] ?? "").split(
          /\b(?:under|within|from|for|budget|please)\b|,\s*i(?: am|'m)\s+(?:jain|vegetarian|veg|eggetarian|nonveg)\s*$/,
        )[0] ?? "";
      const specificNuts = content.replace(/\b(?:tree nuts?|groundnuts?|peanuts?)\b/g, "");
      let recognized = false;
      for (const [alias, kinds] of allergenAliases) {
        if (!alias.test(kinds.length === 2 ? specificNuts : content)) continue;
        recognized = true;
        for (const kind of kinds) allergens.add(kind);
      }
      if (
        (!recognized && !/^spic(?:e|y)/.test(content)) ||
        /\b(?:sesame|mustard|fish|celery|lupin|sulphites|seeds|corn|coconut|tomato|garlic|onion)\b/.test(
          content,
        )
      )
        return clarify(
          "Which ingredients should I exclude? I can verify only the catalogue’s recorded allergens.",
        );
      if (recognized) {
        const residual = allergenAliases
          .reduce((value, [pattern]) => value.replace(new RegExp(pattern.source, "g"), ""), content)
          .replace(/\b(?:and|or|any|a|the|all|products|ingredients|please)\b|[\s,&/-]/g, "");
        if (residual) return clarify("Which exact allergens should I exclude?");
      }
    }
    if (allergens.size) limits.allergens = [...allergens].sort();
    else if (/allerg|intoleran/.test(lower)) return clarify("Which allergens should I exclude?");
  }

  const budgets = [
    ...lower.matchAll(
      /\b(under|below|within|up to|at most|no more than|budget(?: of| is)?|max(?:imum)?)\s*(?:₹\s*|rs\.?\s*|inr\s*)?(\d+(?:\.\d{1,2})?)(?!\d|[.,]\d)(?!\s*(?:min(?:ute)?s?|hours?)\b)/g,
    ),
  ];
  if (budgets.length > 1 || (!budgets.length && /\bbudget\b|₹|\brs\.?\s*\d|\binr\b/.test(lower)))
    return clarify("What is the maximum total budget in rupees?");
  const budget = budgets[0];
  if (budget?.[1] && budget[2]) {
    const paise =
      Math.round(Number(budget[2]) * 100) - (["under", "below"].includes(budget[1]) ? 1 : 0);
    if (paise < 0 || paise > 100_000_000)
      return clarify("What is the maximum total budget in rupees?");
    limits.max_total = paise / 100;
  }
  const eta = [
    ...lower.matchAll(/\b(under|below|within|up to|at most|in)\s*(\d+)\s*(?:minutes?|mins?)\b/g),
  ];
  if (eta.length > 1 || (!eta.length && /\b(?:minutes?|mins?|hours?|eta)\b/.test(lower)))
    return clarify("What is the maximum delivery time in minutes?");
  if (eta[0]?.[2])
    limits.max_eta_minutes =
      Number(eta[0][2]) - (["under", "below"].includes(eta[0][1] ?? "") ? 1 : 0);
  if (
    limits.max_eta_minutes !== undefined &&
    (limits.max_eta_minutes < 1 || limits.max_eta_minutes > 720)
  )
    return clarify("What delivery time from 1 to 720 minutes should I use?");
  if (/\b(?:no spice|not spicy|non[- ]spicy|no spicy food)\b/.test(lower)) limits.max_spice = 0;
  else if (
    /\b(?:mild|low spice|light (?:jain |vegetarian |veg )?(?:lunch|meal|dinner))\b/.test(lower)
  )
    limits.max_spice = 2;
  else if (/\b(?:medium spice)\b/.test(lower)) limits.min_spice = limits.max_spice = 3;
  else if (
    /\b(?:very spicy|extra spicy|high spice|spicy)\b/.test(lower) &&
    !/\bless spicy\b/.test(lower)
  )
    limits.min_spice = 4;
  const level = /\bspice(?: level)?\s*(\d+)\b/.exec(lower);
  if (level?.[1]) {
    const n = Number(level[1]);
    if (
      n > 5 ||
      (limits.max_spice !== undefined && n > limits.max_spice) ||
      (limits.min_spice !== undefined && n < limits.min_spice)
    )
      return clarify("Which spice level from 0 to 5 would you like?");
    limits.min_spice = limits.max_spice = n;
  }
  if (/\bless spicy\b/.test(lower) && proposal.intent !== "swap")
    return clarify("Which dish would you like to replace with a milder option?");

  const set = new RegExp(
    `^(?:please\\s+)?(?:make (?:it|that)|(?:set|change) (.+?) to)\\s+(${numeric})(?:\\s+(?:portions?|servings?))?[.!]?$`,
  ).exec(lower);
  const order = new RegExp(
    `^(?:(?:please|can you|could you|i want to|i'd like to)\\s+)*(?:add|order|buy)\\s+(?:me\\s+)?(?:(${numeric})(?:\\s+(?:portions? of|servings? of))?\\s+)?(?:a |an |the )?(.+)$`,
  ).exec(request);
  let allowsChoice = false;
  const servingPhrase = new RegExp(
    `\\bfor\\s+(${numeric})(?:\\s+(?:people|guests|adults|children|kids))?(?=[,!?]|\\.(?!\\d)|$)`,
  ).exec(request);
  const servings = servingPhrase?.[1];
  if (!servings && /\bfor\s+(?:[+-]?\d|half\b|dozen\b|couple\b|double\b)/.test(lower))
    return clarify("How many whole portions would you like?");
  if (order?.[1] && servings) return clarify("What total quantity should I use?");
  const rawCount = set?.[2] ?? order?.[1] ?? servings;
  const qty = rawCount
    ? (numberWords.get(rawCount.replace("-", " ")) ?? Number(rawCount))
    : undefined;
  if (qty !== undefined && (!Number.isSafeInteger(qty) || qty < 1 || qty > 50))
    return clarify("How many portions would you like, from 1 to 50?");
  if (
    /\b(?:do not|don't|don’t|never|without)\s+(?:add|order|buy|remove|swap|replace)\b/.test(lower)
  )
    return clarify("Would you like recommendations, or would you like to change your cart?");
  let dish = proposal.dish?.text;
  let restaurant = proposal.restaurant?.text;
  let intent = proposal.intent;
  let cuisineRef = proposal.cuisine?.text;
  const explicitMutation =
    /\b(?:add|order|buy|remove|delete|swap|replace|cancel|confirm|checkout|place)\b/.test(lower);
  const servingTarget =
    servingPhrase &&
    !explicitMutation &&
    !set &&
    normalize(request.slice(0, servingPhrase.index)).replace(
      /^(?:please )?(?:find|show me|suggest|recommend) /,
      "",
    );
  const dishFragment = normalize(dish ?? "");
  const repeatedCuisine = Boolean(dishFragment && normalize(cuisineRef ?? "") === dishFragment);
  if (
    servingTarget &&
    !restaurant &&
    (!cuisineRef || repeatedCuisine) &&
    /^(?:[\p{L}]+ ){1,4}[\p{L}]+$/u.test(servingTarget) &&
    !/^(?:i|we|can|could|would|want|need|please|find|show|suggest|recommend|get|bring)\b/.test(
      servingTarget,
    ) &&
    !/\b(?:and|or|not|no|with|without|from|anything|something|meal|food)\b/.test(servingTarget) &&
    (intent === "clarify" || intent === "order" || intent === "browse") &&
    (!dish || dishFragment === servingTarget || servingTarget.endsWith(` ${dishFragment}`))
  ) {
    intent = "browse";
    dish = servingTarget;
    if (repeatedCuisine) cuisineRef = undefined;
  }
  // A proposal may overstate a craving as an order or ask redundantly about
  // established constraints. Only downgrade to read-only browsing.
  if (
    !explicitMutation &&
    !set &&
    ((intent === "order" && !order && (dish || limits.diet || limits.allergens?.length)) ||
      (intent === "clarify" && (limits.diet || limits.allergens?.length)))
  )
    intent = "browse";
  if (set && qty && (intent === "clarify" || intent === "browse")) intent = "quantity";
  if (intent === "browse" || intent === "order" || (intent === "clarify" && !explicitMutation)) {
    const typedTarget =
      (order?.[2] ?? request)
        .replace(
          /^(?:(?:please|find|show me|suggest|recommend|get me|i want|i would like)\s+)+/,
          "",
        )
        .replace(/^(?:a|an|the)\s+/, "")
        .split(
          /\s+(?:under|below|within|up to|at most|no more than|with delivery|delivered|from|in|without|avoid|allergic to|budget|please|for)\b|[,;.!?]/,
        )[0]
        ?.trim() ?? "";
    const typedCuisine = catalogueCuisine(typedTarget);
    if (typedCuisine && (!explicitMutation || !/\bfrom\b/.test(request))) {
      // A catalogue category stated by the user takes precedence over model extraction.
      intent = "browse";
      cuisineRef = typedCuisine;
      dish = undefined;
    } else if (
      !explicitMutation &&
      (limits.max_total !== undefined ||
        alternativeSuffix ||
        /^(?:please\s+)?(?:find|show me|suggest|recommend|i want|i would like)\s+/.test(request)) &&
      /^[\p{L}]+(?:[ -][\p{L}]+){0,5}$/u.test(typedTarget) &&
      !/\b(?:something|anything|whatever|food|meal|dish|item|option|breakfast|lunch|dinner|fastest|cheapest|spiciest|best|spicy|mild|light|veg|vegetarian|jain|and|or|not|no|with)\b/.test(
        typedTarget,
      )
    ) {
      intent = "browse";
      dish = typedTarget;
    }
    if (intent === "browse" && /\bfrom\b/.test(request)) {
      const from =
        /\bfrom\s+([^,.!?;]+?)(?=\s+(?:under|below|within|without|in|please)\b|[,;.!?]|$)/.exec(
          request,
        )?.[1];
      if (!from || /\b(?:and|or|instead of|but not)\b/.test(from))
        return clarify("Which restaurant should I use?");
      restaurant = from;
    }
  }
  if (intent === "order") {
    if (!order) return clarify("Which dish would you like to add to your cart?");
    const namedChoice =
      /^from\s+[^,]+,\s*(?:whatever (?:they|you) recommend|anything|any dish)[.!?]?$/i.test(
        order[2] ?? "",
      );
    const target =
      order[2]
        ?.split(
          /\s+(?:from|under|below|within|up to|at most|no more than|with delivery|delivered|in|without|avoid|allergic to|budget|please|for)\b|[,;.!?]/,
        )[0]
        ?.trim() ?? "";
    allowsChoice =
      !dish && (namedChoice || /^(?:something|anything|any dish)(?:\s|$)/.test(target));
    if (/^(?:\d|half\b|dozen\b|couple\b|double\b)/.test(target))
      return clarify("How many portions would you like?");
    if (/\b(?:and|or|instead of|but not)\b/.test(target))
      return clarify("Which single dish would you like to add?");
    if (!allowsChoice && (!dish || !target || normalize(target) !== normalize(dish))) {
      // An inflected or omitted reference may trigger a read-only search.
      if (!order[1] || !target || (dish && normalize(target) !== `${normalize(dish)}s`))
        return clarify("Which single dish would you like to add?");
      intent = "browse";
      dish ??= target;
    }
    const location = order[2]?.match(
      /\bin\s+([^,;.!?]+?)(?=\s+(?:under|within|without|please)\b|[,;.!?]|$)/,
    )?.[1];
    if (
      location &&
      !/^\d+\s*(?:mins?|minutes?)$/.test(location) &&
      !cities.some(
        (city) =>
          city.toLowerCase() === location || (city === "Bengaluru" && location === "bangalore"),
      )
    )
      return clarify("Which supported delivery city should I use?");
    const from = order[2]?.match(
      /\bfrom\s+([^,;.!?]+?)(?=\s+(?:under|within|in|without|please)\b|[,;.!?]|$)/,
    )?.[1];
    if (/\bfrom\b/.test(order[2] ?? "")) {
      const named = normalize(from ?? "");
      const suggested = normalize(restaurant ?? "");
      if (
        !from ||
        /\b(?:and|or|instead of|but not)\b/.test(from) ||
        (suggested &&
          suggested !== named &&
          !named.startsWith(`${suggested} `) &&
          !suggested.startsWith(`${named} `))
      )
        return clarify("Which restaurant should I order from?");
      // An explicit user-authored merchant clause remains an exact filter even
      // when the proposal omits the redundant merchant reference.
      restaurant = from;
    }
  }
  if (intent === "quantity") {
    if (!set || !qty) return clarify("What total quantity should I set?");
    dish = set[1]?.replace(/^the\s+/, "");
  }
  if (proposal.intent === "remove") {
    const removal = /^(?:please\s+)?(?:remove|delete)\s+(?:the\s+)?([^.!?]+)[.!?]?$/.exec(lower);
    if (!removal?.[1] || /\b(?:and|or)\b/.test(removal[1]))
      return clarify("Which one cart item would you like to remove?");
    dish = removal[1];
  }
  if (proposal.intent === "swap") {
    const source = /^(?:please\s+)?(?:swap|replace)\s+(?:the\s+)?(.+?)\s+(?:for|with)\b/.exec(
      lower,
    );
    if (!source?.[1] || /\b(?:and|or)\b/.test(source[1]))
      return clarify("Which one cart item would you like to replace?");
    dish = source[1];
  }
  if (proposal.intent === "track" && !/\b(?:track|status|where)\b/.test(lower))
    return clarify("Which order would you like to track?");
  if (proposal.intent === "cancel" && !/^(?:please\s+)?cancel\b/.test(lower))
    return clarify("Which order would you like to cancel?");
  if (
    proposal.intent === "tighten" &&
    !/^(?:please\s+)?(?:set|lower|reduce|tighten|limit|cap)\b/i.test(lower)
  )
    return clarify("Which limit would you like to change?");
  if (intent === "clarify") return clarify("Which dish or cuisine would you like?");
  const dietLabel =
    limits.diet &&
    /^(?:jain|veg|vegetarian|eggetarian|non veg|non vegetarian|nonveg)(?: (?:food|meal|lunch|dinner|breakfast))?$/.test(
      normalize(cuisineRef ?? ""),
    );
  return {
    intent,
    dish,
    restaurant,
    cuisine: dietLabel ? undefined : (catalogueCuisine(cuisineRef ?? "") ?? cuisineRef),
    city: cities[0],
    limits,
    qty,
    lowerSpice: /\bless spicy\b/.test(lower),
    allowsChoice,
    allowsAlternative: Boolean(
      alternativeSuffix &&
        (dish || cuisineRef) &&
        !/\b(?:and|or|instead of|but not)\b/.test(request),
    ),
  } as const;
}
