"use client";

import { useEffect, useState } from "react";
import { collection, limit, orderBy, query } from "firebase/firestore";
import { getFirebase } from "../lib/firebase";
import { shoppingLimits } from "../lib/shopping";
import type { ShoppingItem } from "../lib/shopping";
import { watchGroupCollection } from "../services/groupSnapshots";

export function useShopping(groupId: string, attempt: number) {
  const [state, setState] = useState<{ key: string; items: ShoppingItem[]; error: string; incomplete: boolean }>();
  const key = groupId + ":" + attempt;
  useEffect(() => {
    const firebase = getFirebase();
    if (!firebase || !groupId) return;
    let active = true;
    const fail = (error: string) => { if (active) setState({ key, items: [], error, incomplete: false }); };
    const timer = window.setTimeout(() => fail("Le serveur ne répond pas. Vérifiez votre connexion."), 12000);
    const request = query(collection(firebase.db, "groups", groupId, "shoppingItems"), orderBy("createdAt"), limit(shoppingLimits.items + 1));
    const stop = watchGroupCollection(request, (snapshot) => {
      window.clearTimeout(timer);
      if (active) setState({ key, error: "", incomplete: snapshot.size > shoppingLimits.items,
        items: snapshot.docs.slice(0, shoppingLimits.items).map((doc) => ({ ...doc.data(), id: doc.id }) as ShoppingItem) });
    }, (error) => {
      window.clearTimeout(timer);
      fail(error.code === "permission-denied" ? "Vous n’avez plus accès à cette liste." : "Impossible de charger la liste.");
    });
    return () => { active = false; window.clearTimeout(timer); stop(); };
  }, [groupId, key]);
  return state?.key === key ? state : undefined;
}
