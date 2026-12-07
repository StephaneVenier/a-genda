import type { Timestamp } from "firebase/firestore";
import type { RecipeSnapshot } from "./recipes.ts";
import { civilDate, monday, plusDays, today } from "./calendarViews.ts";

export const mealSlots = { lunch: "Midi", dinner: "Soir" } as const;
export type MealSlot = keyof typeof mealSlots;
export const mealLimits = { title: 120, notes: 1000, servings: 99 } as const;
export const firstMealDate = "1900-01-01";
export const lastMealDate = "9998-12-31";
export const mealWeekLimit = 15; // Fourteen valid slots plus an overflow sentinel.

export type MealInput = { date: string; slot: MealSlot; title: string; servings: number | null; notes: string };
export type Meal = MealInput & {
  id: string; revision: string; createdBy: string; updatedBy: string; createdAt: Timestamp; updatedAt: Timestamp;
  recipe?: RecipeSnapshot | null;
};
export const isMealSlot = (value: unknown): value is MealSlot => value === "lunch" || value === "dinner";
export function isMealDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < firstMealDate || value > lastMealDate) return false;
  const date = new Date(value + "T00:00Z");
  return Number.isFinite(+date) && civilDate(date) === value;
}
export const mealId = (date: string, slot: MealSlot) => date + "_" + slot;
export function mealWeek(date: string) {
  const start = monday(new Date(date + "T00:00Z"));
  const days = Array.from({ length: 7 }, (_, index) => civilDate(plusDays(start, index)));
  return { start: days[0], end: civilDate(plusDays(start, 7)), days };
}
export const currentMealDate = (now?: number) => civilDate(today(now));
export const shiftMealWeek = (date: string, steps: number) => civilDate(plusDays(new Date(date + "T00:00Z"), steps * 7));
