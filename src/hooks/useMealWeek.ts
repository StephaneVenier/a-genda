"use client";

import { useEffect, useState } from "react";
import { getFirebase } from "../lib/firebase";
import { isMealDate, isMealSlot, mealId, mealWeekLimit } from "../lib/mealPlanner";
import type { Meal } from "../lib/mealPlanner";
import { watchGroupCollection } from "../services/groupSnapshots";
import { mealWeekQuery } from "../services/mealSnapshots";

export function useMealWeek(groupId: string, start: string, end: string, attempt: number) {
  const [state, setState] = useState<{ key: string; meals: Meal[]; error: string }>();
  const key = `${groupId}:${start}:${attempt}`;
  useEffect(() => {
    const firebase = getFirebase();
    if (!firebase || !groupId) return;
    let active = true;
    const timer = window.setTimeout(() => {
      if (active) setState({ key, meals: [], error: "Le serveur ne répond pas. Vérifiez votre connexion." });
    }, 12000);
    const unsubscribe = watchGroupCollection(mealWeekQuery(firebase.db, groupId, start, end), (snapshot) => {
      if (!active) return;
      window.clearTimeout(timer);
      const meals = snapshot.docs.map((item) => ({ ...item.data(), id: item.id }) as Meal);
      const invalid = meals.length >= mealWeekLimit || meals.some(({ id, date, slot }) =>
        !isMealDate(date) || !isMealSlot(slot) || mealId(date, slot) !== id);
      setState({ key, meals: invalid ? [] : meals, error: invalid ? "Les créneaux reçus sont incohérents." : "" });
    }, (error) => {
      window.clearTimeout(timer);
      if (active) setState({ key, meals: [], error: error.code === "permission-denied"
        ? "Vous n’avez plus accès aux repas de ce groupe." : "Impossible de charger cette semaine." });
    });
    return () => { active = false; window.clearTimeout(timer); unsubscribe(); };
  }, [groupId, start, end, key]);
  return state?.key === key ? state : undefined;
}
