import type { Ingredient } from "./recipes.ts";
import { shoppingLimits } from "./shopping.ts";
import type { ShoppingDetails } from "./shopping.ts";

export const ingredientToShoppingUnit = {
  g: "g", kg: "kg", ml: "ml", l: "l", piece: "piece", tsp: "tsp", tbsp: "tbsp", other: "other",
} as const satisfies Record<NonNullable<Ingredient["unit"]>, NonNullable<ShoppingDetails["unit"]>>;
const portionsValid = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 99;

export function proposedQuantity(quantity: number | null, servings: unknown, portions: unknown) {
  const needsReference = quantity !== null && (!portionsValid(servings) || !portionsValid(portions));
  const value = quantity === null ? null : needsReference ? quantity : quantity * (servings as number) / (portions as number);
  const invalid = value !== null && (!Number.isFinite(value) || value < shoppingLimits.minQuantity || value > shoppingLimits.maxQuantity);
  return { quantity: invalid ? null : value, needsReference, invalid };
}
export type MenuProposal = Pick<ShoppingDetails, "name" | "quantity" | "unit" | "category"> & {
  id: string; mealId: string; needsReference: boolean; invalid: boolean; duplicate: boolean;
};
export type MenuOrigin = { id: string; title: string; recipeName: string | null; versionChanged: boolean; archived: boolean;
  issue: "missing" | "invalid" | null; ingredients: MenuProposal[] };
export type MenuPreview = { requestId: string; fingerprint: string; week: string; meals: number; usable: number; ignored: number;
  review: number; capacity: number; origins: MenuOrigin[];
  existing: { name: string; quantity: number | null; unit: ShoppingDetails["unit"]; purchased: boolean }[];
};
