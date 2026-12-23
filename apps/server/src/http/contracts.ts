import { registerHooks } from "node:module";

// Resolve the frozen HTTP module's extensionless common import for native Node.
// Scope the temporary hook to this exact workspace module and dependency.
const contractEntry = import.meta.resolve("@twiggy/contracts");
const httpUrl = new URL("http.ts", contractEntry).href;
const chatUrl = new URL("chat.ts", contractEntry).href;
const commonUrl = new URL("common.ts", contractEntry).href;
const common: typeof import("../../node_modules/@twiggy/contracts/src/common.ts") = await import(
  commonUrl
);
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    const sharedImport =
      (context.parentURL === httpUrl || context.parentURL === chatUrl) && specifier === "./common";
    const chatHttp = context.parentURL === chatUrl && specifier === "./http";
    return nextResolve(sharedImport ? commonUrl : chatHttp ? httpUrl : specifier, context);
  },
});
export let chat: typeof import("../../node_modules/@twiggy/contracts/src/chat.ts");
export let mcp: typeof import("../../node_modules/@twiggy/contracts/src/mcp.ts");
let http: typeof import("../../node_modules/@twiggy/contracts/src/http.ts");
try {
  http = await import(httpUrl);
  chat = await import(chatUrl);
  mcp = await import(new URL("mcp.ts", contractEntry).href);
} finally {
  hooks.deregister();
}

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
export const {
  Cart,
  Preview,
  Order,
  OrderQuery,
  OrderPage,
  Status,
  StatusEvent,
  Dish,
  DishId,
  Filter,
  Limits,
  Menu,
  Quantity,
  Restaurant,
  RestaurantId,
  Search,
} = http;
export type Address = ReturnType<typeof Address.parse>;
export type AddressInput = ReturnType<typeof AddressInput.parse>;
export type AddressUpdate = ReturnType<typeof AddressUpdate.parse>;
export type Profile = ReturnType<typeof Profile.parse>;
export type Cart = ReturnType<typeof Cart.parse>;
export type Dish = ReturnType<typeof Dish.parse>;
export type Filter = ReturnType<typeof Filter.parse>;
export type Limits = ReturnType<typeof Limits.parse>;
export type Restaurant = ReturnType<typeof Restaurant.parse>;
export type Diet = ReturnType<typeof Diet.parse>;
export type Allergen = ReturnType<typeof Allergens.parse>[number];

export type Order = ReturnType<typeof Order.parse>;
export type Status = ReturnType<typeof Status.parse>;
