// The frozen package exports a TypeScript barrel with extensionless imports.
// Node's native ESM loader can load its standalone common module directly, without
// rewriting the shared package or compiling a second schema implementation.
const common: typeof import("../../node_modules/@twiggy/contracts/src/common.ts") = await import(
  new URL("common.ts", import.meta.resolve("@twiggy/contracts")).href
);

export const {
  Address,
  AddressInput,
  AddressUpdate,
  Allergens,
  ApiError,
  City,
  Diet,
  Grant,
  IssuedGrant,
  Id,
  Profile,
  Rupees,
  Version,
} = common;
export type Address = ReturnType<typeof Address.parse>;
export type AddressInput = ReturnType<typeof AddressInput.parse>;
export type AddressUpdate = ReturnType<typeof AddressUpdate.parse>;
export type Profile = ReturnType<typeof Profile.parse>;
