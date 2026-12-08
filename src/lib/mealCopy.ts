import { isMealDate, isMealSlot, mealWeek } from "./mealPlanner.ts";
import type { MealInput, MealSlot } from "./mealPlanner.ts";
import type { RecipeSnapshot } from "./recipes.ts";

export type MealPosition = { date: string; slot: MealSlot };
export type MealCopyTarget = { kind: "meal"; from: MealPosition; to: MealPosition } |
  { kind: "week"; from: string; to: string };
export type CopyContent = MealInput & { recipe: RecipeSnapshot | null };
export type MealCopyPreview = { fingerprint: string; total: number; available: number; conflicts: MealPosition[]; meal: CopyContent | null };

export function copyPairs(target: MealCopyTarget): { from: MealPosition; to: MealPosition }[] {
  if (target.kind === "meal") {
    if (![target.from, target.to].every((item) => isMealDate(item.date) && isMealSlot(item.slot))) throw new Error("invalid-fields");
    if (target.from.date === target.to.date && target.from.slot === target.to.slot) throw new Error("same-destination");
    return [{ from: target.from, to: target.to }];
  }
  if (!isMealDate(target.from) || !isMealDate(target.to)) throw new Error("invalid-fields");
  const source = mealWeek(target.from);
  const destination = mealWeek(target.to);
  if (source.start === destination.start) throw new Error("same-destination");
  if (![...source.days, ...destination.days].every(isMealDate)) throw new Error("invalid-fields");
  return source.days.flatMap((date, index) => (["lunch", "dinner"] as const).map((slot) => ({
    from: { date, slot }, to: { date: destination.days[index], slot },
  })));
}
