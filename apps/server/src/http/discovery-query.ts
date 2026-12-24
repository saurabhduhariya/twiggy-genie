import { z } from "zod";
import { Filter } from "./contracts.ts";

// Decode GET query literals before applying the unchanged shared Filter schema.
const integer = z.string().regex(/^\d+$/).transform(Number);
const decimal = z
  .string()
  .regex(/^\d+(?:\.\d+)?$/)
  .transform(Number);
const money = z
  .string()
  .regex(/^\d+(?:\.\d{1,2})?$/)
  .transform(Number);
const boolean = z.enum(["true", "false"]).transform((value) => value === "true");

export const DiscoveryQuery = z
  .strictObject({
    city: z.string(),
    restaurantName: z.string(),
    cuisine: z.string(),
    dishName: z.string(),
    diet: z.string(),
    allergens: z
      .union([z.string(), z.array(z.string())])
      .transform((value) => (typeof value === "string" ? [value] : value)),
    veg: boolean,
    minRating: decimal,
    minDishRating: decimal,
    minPrice: money,
    maxPrice: money,
    quantity: integer,
    maxTotal: money,
    maxEtaMinutes: integer,
    minSpice: integer,
    maxSpice: integer,
    openOnly: boolean,
  })
  .partial()
  .pipe(Filter);
