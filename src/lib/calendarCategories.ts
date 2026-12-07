import { categories } from "./calendarModel.ts";
import type { Category } from "./calendarModel.ts";

export const customPrefix = "custom:";
export const customCategoryId = (value: string) => /^custom:[A-Za-z0-9]{20}$/.test(value);
export const categoryPalette = {
  violet: ["Violet", "bg-violet-100 text-violet-900"],
  blue: ["Bleu", "bg-blue-100 text-blue-900"],
  green: ["Vert", "bg-green-100 text-green-900"],
  pink: ["Rose", "bg-pink-100 text-pink-900"],
  orange: ["Orange", "bg-orange-100 text-orange-900"],
  yellow: ["Jaune", "bg-yellow-100 text-yellow-900"],
  slate: ["Ardoise", "bg-slate-200 text-slate-800"],
} as const;
export type CategoryColor = keyof typeof categoryPalette;
export type CustomCategory = { id: string; name: string; color: CategoryColor; archived: boolean };
export type EventCategory = { category: string; categoryLabel?: string | null; color: string };
export const paletteColor = (value: unknown): value is CategoryColor => typeof value === "string" && Object.hasOwn(categoryPalette, value);

export function categoryDisplay(event: EventCategory) {
  if (Object.hasOwn(categories, event.category)) {
    const [label, , style] = categories[event.category as Category];
    return { label, style };
  }
  return {
    label: event.categoryLabel || "Catégorie indisponible",
    style: paletteColor(event.color) ? categoryPalette[event.color][1] : categories.other[2],
  };
}
