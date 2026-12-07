import type { User } from "firebase/auth";

export async function saveCalendar(user: User, groupId: string, resource: "events" | "familyProfiles",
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
    "invalid-fields": "Vérifiez les champs du formulaire.",
    forbidden: "Vous n’avez plus accès à cette action.",
    "not-found": "Cet élément n’existe plus.",
    unauthenticated: "Reconnectez-vous pour continuer.",
  };
  throw new Error(Object.hasOwn(messages, body?.code) ? messages[body.code] : "Enregistrement impossible. Réessayez.");
}
