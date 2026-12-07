"use client";

import { useEffect, useState } from "react";
import { collection, limit, orderBy, query } from "firebase/firestore";
import { getFirebase } from "../lib/firebase";
import { recipeLimits } from "../lib/recipes";
import type { Recipe } from "../lib/recipes";
import { watchGroupCollection } from "../services/groupSnapshots";

export function useRecipes(groupId: string, attempt: number) {
  const [state, setState] = useState<{ key: string; items: Recipe[]; error: boolean; incomplete: boolean }>();
  const key = groupId + ":" + attempt;
  useEffect(() => {
    const firebase = getFirebase();
    if (!firebase || !groupId) return;
    const fail = () => setState({ key, items: [], error: true, incomplete: false });
    const timer = window.setTimeout(fail, 12000);
    const request = query(collection(firebase.db, "groups", groupId, "recipes"), orderBy("name"), limit(recipeLimits.catalogue + 1));
    const stop = watchGroupCollection(request, (snapshot) => {
      window.clearTimeout(timer);
      setState({ key, error: false, incomplete: snapshot.size > recipeLimits.catalogue,
        items: snapshot.docs.slice(0, recipeLimits.catalogue).map((doc) => ({ ...doc.data(), id: doc.id }) as Recipe) });
    }, () => { window.clearTimeout(timer); fail(); });
    return () => { window.clearTimeout(timer); stop(); };
  }, [groupId, key]);
  return state?.key === key ? state : undefined;
}
