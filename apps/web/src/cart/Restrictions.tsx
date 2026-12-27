import type { Cart, Profile } from "@twiggy/contracts";
import { getAllergenLabel, getDietLabel } from "../profile/validation";

export function Restrictions({ profile, limits }: { profile: Profile; limits: Cart["limits"] }) {
  const order = [
    limits.diet && getDietLabel(limits.diet),
    limits.allergens?.length
      ? `Excludes ${limits.allergens.map(getAllergenLabel).join(", ")}`
      : null,
    limits.maxEtaMinutes && `Within ${limits.maxEtaMinutes} min`,
    limits.minSpice !== undefined && `Spice at least ${limits.minSpice}/5`,
    limits.maxSpice !== undefined && `Spice up to ${limits.maxSpice}/5`,
  ].filter(Boolean);
  return (
    <>
      <p>
        {getDietLabel(profile.diet)} ·{" "}
        {profile.allergens.length
          ? `Excludes ${profile.allergens.map(getAllergenLabel).join(", ")}`
          : "No allergen exclusions"}
      </p>
      {order.length > 0 && <p>For this order · {order.join(" · ")}</p>}
    </>
  );
}
