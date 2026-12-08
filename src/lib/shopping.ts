import type { Timestamp } from "firebase/firestore";

export const shoppingCategories = {
  produce: ["Fruits et légumes", "bg-green-50 text-green-950", "🍏"],
  meat: ["Viandes et poissons", "bg-rose-50 text-rose-950", "🐟"],
  fresh: ["Produits frais", "bg-sky-50 text-sky-950", "🥛"],
  bakery: ["Boulangerie", "bg-amber-50 text-amber-950", "🥖"],
  savory: ["Épicerie salée", "bg-orange-50 text-orange-950", "🧂"],
  sweet: ["Épicerie sucrée", "bg-pink-50 text-pink-950", "🍯"],
  frozen: ["Surgelés", "bg-cyan-50 text-cyan-950", "❄"],
  drinks: ["Boissons", "bg-indigo-50 text-indigo-950", "🧃"],
  hygiene: ["Hygiène", "bg-fuchsia-50 text-fuchsia-950", "🧼"],
  household: ["Entretien et maison", "bg-teal-50 text-teal-950", "🏠"],
  other: ["Autre", "bg-violet-50 text-violet-950", "•"],
} as const;
export const shoppingUnits = {
  piece: "Pièce", g: "g", kg: "kg", ml: "ml", l: "L", tsp: "Cuillère à café", tbsp: "Cuillère à soupe",
  pack: "Paquet", box: "Boîte", bottle: "Bouteille", jar: "Pot", bag: "Sachet", other: "Autre",
} as const;
export const shoppingLimits = { items: 200, name: 120, notes: 1000, minQuantity: 0.001, maxQuantity: 100000 } as const;
export type ShoppingDetails = {
  name: string; quantity: number | null; unit: keyof typeof shoppingUnits | null;
  category: keyof typeof shoppingCategories; notes: string;
};
export type MenuContribution = { mealId: string; recipeId: string; recipeRevision: string; mealTitle: string; quantity: number | null };
export type ShoppingProvenance = ({ week: string } & MenuContribution) | {
  week: string;
  quantity: number;
  contributions: (MenuContribution & { ingredientIndex: number; unit: ShoppingDetails["unit"] })[];
};
export type ShoppingItem = ShoppingDetails & {
  id: string; purchased: boolean; source: "manual" | "menu"; revision: string; detailsRevision: string;
  provenance?: ShoppingProvenance;
  createdBy: string; updatedBy: string; createdAt: Timestamp; updatedAt: Timestamp;
  purchasedBy: string | null; purchasedAt: Timestamp | null;
};
export type BulkScope = "purchased" | "all";
export type ShoppingFilter = "all" | "remaining" | "purchased";

export function summarizeShopping(items: readonly Pick<ShoppingItem, "purchased">[]) {
  const purchased = items.filter((item) => item.purchased).length;
  return { total: items.length, purchased, remaining: items.length - purchased,
    progress: items.length ? Math.round(100 * purchased / items.length) : 0 };
}
export function formatQuantity(quantity: number | null, unit: ShoppingDetails["unit"]) {
  return [quantity?.toLocaleString("fr-FR", { maximumFractionDigits: 20 }), unit && shoppingUnits[unit]].filter(Boolean).join(" ");
}
