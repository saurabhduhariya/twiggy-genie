import type { AddressInput } from "../http/contracts.ts";
import { HttpError } from "../http/errors.ts";

// Rounded city means from the approved dataset analysis, used for the simulation boundary.
export const cityCentres = {
  Bengaluru: [12.9680135, 77.587095],
  Mumbai: [19.058968, 72.878222],
  Delhi: [28.622484, 77.214566],
  Hyderabad: [17.3892275, 78.4803605],
  Chennai: [13.0689295, 80.2746715],
  Pune: [18.51159, 73.874473],
} as const;

export function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const radians = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * radians) / 2) ** 2 +
    Math.cos(lat1 * radians) *
      Math.cos(lat2 * radians) *
      Math.sin(((lng2 - lng1) * radians) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.max(0, Math.min(1, a))));
}

export function normalizeAddress(input: AddressInput): AddressInput {
  const [lat, lng] = cityCentres[input.city];
  const normalized = {
    label: input.label,
    city: input.city,
    lat: Number(input.lat.toFixed(7)),
    lng: Number(input.lng.toFixed(7)),
  };
  if (
    distanceKm(lat, lng, input.lat, input.lng) > 50 ||
    distanceKm(lat, lng, normalized.lat, normalized.lng) > 50
  ) {
    throw new HttpError(
      422,
      "INVALID_LOCATION",
      "Address lies outside the selected city simulation boundary",
    );
  }
  return normalized;
}
