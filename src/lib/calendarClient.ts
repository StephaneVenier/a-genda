import type { User } from "firebase/auth";

export async function saveCalendar(user: User, groupId: string, resource: "events" | "familyProfiles" | "calendarCategories",
  action: "create" | "update" | "delete", id: string | undefined, data: object) {
  const result = await fetch(`/api/groups/${encodeURIComponent(groupId)}/calendar`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ resource, action, id, data }),
  });
  if (result.ok) return;
  const body = await result.json().catch(() => null);
  const messages: Record<string, string> = {
    "invalid-date": "Vérifiez les dates et heures. La fin doit suivre le début et les heures inexistantes sont refusées.",
    "invalid-person": "Une personne sélectionnée n’est plus disponible dans le groupe.",
    "invalid-category": "Vérifiez la catégorie : elle est indisponible, archivée ou invalide.",
    "invalid-fields": "Vérifiez les champs du formulaire.",
    "invalid-recurrence": "Vérifiez la fréquence, l’intervalle et la fin. En mode hebdomadaire, sélectionnez aussi le jour du début.",
    "series-duration": "Un événement récurrent peut s’étendre sur 31 jours civils maximum.",
    "stale-series": "Cette série a changé. Fermez la fenêtre et rouvrez l’événement avant de réessayer.",
    "series-has-exceptions": "Des occurrences ont déjà été déplacées, modifiées ou annulées. Le changement de dates, d’horaires ou de règle est refusé pour les préserver.",
    "too-many-exceptions": "Cette série a atteint la limite de 32 exceptions. Choisissez une autre portée.",
    "start-before-split": "Le nouveau début doit rester dans le segment de série modifié.",
    forbidden: "Vous n’avez plus accès à cette action.",
    "not-found": "Cet élément n’existe plus.",
    unauthenticated: "Reconnectez-vous pour continuer.",
  };
  throw new Error(Object.hasOwn(messages, body?.code) ? messages[body.code] : "Enregistrement impossible. Réessayez.");
}
