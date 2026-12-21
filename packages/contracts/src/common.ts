import { z } from "zod";
export const revision = 1;
export const Id = z.uuid(),
  Version = z.int().nonnegative(),
  Time = z.iso.datetime(),
  Text = z.string().trim().min(1);
export const Code = z.string().regex(/^[A-Z][A-Z_0-9]*$/);
export const ApiError = z.strictObject({
  error: z.strictObject({ code: Code, message: Text, retryable: z.boolean(), requestId: Id }),
});
export type ApiError = z.infer<typeof ApiError>;
export const Session = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("anonymous") }),
  z.strictObject({ state: z.literal("verificationPending"), email: z.email() }),
  z.strictObject({ state: z.literal("authenticated"), email: z.email() }),
]);
export type Session = z.infer<typeof Session>;
export const Credentials = z.strictObject({ email: z.email(), password: z.string().min(1) });
export const TransportFailure = z.union([
  z.strictObject({ kind: z.enum(["offline", "aborted", "invalid_response", "interrupted"]) }),
  z.strictObject({
    kind: z.literal("auth"),
    code: z.enum(["invalid", "unverified", "rate_limited", "unavailable"]),
    message: Text,
  }),
  ApiError,
]);
export type TransportFailure = z.infer<typeof TransportFailure>;
export const Grant = z.strictObject({ id: Id, expiresAt: Time });
export const IssuedGrant = Grant.extend({ token: Text });
export const Diet = z.enum(["veg", "jain", "eggetarian", "nonveg"]);
export const City = z.enum(["Bengaluru", "Chennai", "Pune", "Mumbai", "Hyderabad", "Delhi"]);
export const Allergen = z.enum([
  "dairy",
  "gluten",
  "soy",
  "peanut",
  "tree_nut",
  "egg",
  "shellfish",
]);
export const Allergens = z.array(Allergen).refine((a) => new Set(a).size === a.length);
export const Rupees = z
  .number()
  .min(0)
  .max(1_000_000)
  .refine((n) => Math.round(n * 100) / 100 === n);
export const Profile = z.strictObject({
  diet: Diet,
  allergens: Allergens,
  budget: Rupees.nullable(),
  addressId: Id.nullable(),
  version: Version,
});
export const AddressInput = z.strictObject({
  label: Text.max(160),
  city: City,
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export const AddressUpdate = AddressInput.extend({ version: Version });
export const Address = AddressUpdate.extend({ id: Id, simulated: z.boolean() });
export type Profile = z.infer<typeof Profile>;
export type Address = z.infer<typeof Address>;
export type Diet = z.infer<typeof Diet>;
export type Allergen = z.infer<typeof Allergen>;
export type Grant = z.infer<typeof Grant>;
