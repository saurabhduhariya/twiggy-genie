import {
  DELIVERY_ADDRESS_MAX_LENGTH,
  SUPPORTED_CITIES,
  type AddressPosition,
  type CityValue,
} from "./validation";

export async function lookupAddress(
  position: AddressPosition,
  signal: AbortSignal,
): Promise<{ label: string; city: CityValue | undefined } | null> {
  const url = new URL("https://photon.komoot.io/reverse");
  url.search = new URLSearchParams({
    lat: position.lat.toFixed(5),
    lon: position.lng.toFixed(5),
    radius: "0.25",
    limit: "1",
    lang: "en",
  }).toString();

  try {
    const response = await fetch(url, {
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    });
    if (!response.ok) return null;
    const data: unknown = await response.json();
    if (!data || typeof data !== "object" || !("features" in data) || !Array.isArray(data.features))
      return null;
    const feature: unknown = data.features[0];
    if (!feature || typeof feature !== "object" || !("properties" in feature)) return null;
    if (!feature.properties || typeof feature.properties !== "object") return null;
    const properties = feature.properties as Record<string, unknown>;

    const field = (key: string) => {
      const value = properties[key];
      return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
    };
    if (field("countrycode") !== "IN") return null;

    const street = field("street");
    const name = field("name");
    const houseNumber = field("housenumber");
    const place = street || (field("type") === "street" ? name : "");
    const building = field("type") === "house" && name !== street ? name : "";
    if (!place && !building) return null;

    const parts = [
      building,
      [houseNumber, place].filter(Boolean).join(" "),
      field("locality") || field("district"),
      [field("city"), field("postcode")].filter(Boolean).join(" "),
    ];
    const address = [...new Set(parts.filter(Boolean))].join(", ");
    const cityName = field("city").toLowerCase();
    const canonicalCity = cityName === "bangalore" ? "bengaluru" : cityName === "new delhi" ? "delhi" : cityName;
    const city = SUPPORTED_CITIES.find((supported) => supported.toLowerCase() === canonicalCity);
    return { label: address.slice(0, DELIVERY_ADDRESS_MAX_LENGTH).trimEnd(), city };
  } catch {
    return null;
  }
}
