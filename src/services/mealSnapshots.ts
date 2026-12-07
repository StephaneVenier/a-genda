import { collection, limit, orderBy, query, where } from "firebase/firestore";
import type { Firestore } from "firebase/firestore";
import { mealWeekLimit } from "../lib/mealPlanner.ts";

export function mealWeekQuery(db: Firestore, groupId: string, start: string, end: string) {
  return query(collection(db, "groups", groupId, "meals"), where("date", ">=", start),
    where("date", "<", end), orderBy("date"), limit(mealWeekLimit));
}
