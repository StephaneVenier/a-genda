import type { Timestamp } from "firebase/firestore";

export const recipeTypes = { dish: "Plat simple", recipe: "Recette détaillée" } as const;
export const recipeCategories = { starter: "Entrée", main: "Plat principal", side: "Accompagnement", dessert: "Dessert", other: "Autre" } as const;
export const ingredientUnits = { g: "g", kg: "kg", ml: "ml", l: "L", piece: "pièce", tsp: "cuillère à café", tbsp: "cuillère à soupe", other: "autre" } as const;
export const recipeLimits = { name: 120, description: 1200, instructions: 5000, notes: 1000, ingredients: 40,
  ingredientName: 100, quantity: 100000, portions: 99, minutes: 1440, documentBytes: 65536, catalogue: 200 } as const;
export const isRecipeId = (id: unknown): id is string => typeof id === "string" && /^[A-Za-z0-9]{20}$/.test(id);
export type Ingredient = { name: string; quantity: number | null; unit: keyof typeof ingredientUnits | null };
export type RecipeInput = {
  name: string; kind: keyof typeof recipeTypes; description: string; category: keyof typeof recipeCategories | null;
  portions: number | null; prepMinutes: number | null; cookMinutes: number | null; notes: string;
  ingredients: Ingredient[]; instructions: string;
};
export type Recipe = RecipeInput & {
  id: string; archived: boolean; revision: string; createdBy: string; updatedBy: string; createdAt: Timestamp; updatedAt: Timestamp;
};
export type RecipeSnapshot = Pick<Recipe, "id" | "name" | "kind" | "portions" | "revision">;
export const searchName = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("fr").trim();
