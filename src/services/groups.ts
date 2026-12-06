import { collection, doc, serverTimestamp, updateDoc, writeBatch } from "firebase/firestore";
import type { Firestore, Timestamp } from "firebase/firestore";

export const groupColors = {
  violet: { label: "Lavande", tone: "bg-violet-100 text-violet-800" },
  sky: { label: "Ciel", tone: "bg-sky-100 text-sky-800" },
  emerald: { label: "Menthe", tone: "bg-emerald-100 text-emerald-800" },
  rose: { label: "Rose", tone: "bg-rose-100 text-rose-800" },
};

export const groupIcons = { home: "🏠", heart: "💜", tree: "🌿", star: "⭐" };
export const roleLabels = { owner: "Propriétaire", admin: "Admin", member: "Membre" };
export type GroupRole = keyof typeof roleLabels;

export type GroupSettings = {
  name: string;
  description: string;
  color: keyof typeof groupColors;
  icon: keyof typeof groupIcons;
};

export type GroupMember = { uid: string; displayName: string; role: GroupRole; joinedAt: Timestamp };
export type FamilyGroup = GroupSettings & {
  id: string;
  ownerId: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  members: GroupMember[];
  role: GroupRole;
};

export async function createGroup(db: Firestore, uid: string, displayName: string, settings: GroupSettings) {
  const group = doc(collection(db, "groups"));
  const batch = writeBatch(db);
  batch.set(group, {
    ...settings,
    ownerId: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(group, "members", uid), {
    uid,
    role: "owner",
    displayName,
    joinedAt: serverTimestamp(),
  });
  batch.set(doc(db, "users", uid, "memberships", group.id), { groupId: group.id });
  await batch.commit();
}

export function updateGroup(db: Firestore, id: string, settings: GroupSettings) {
  return updateDoc(doc(db, "groups", id), { ...settings, updatedAt: serverTimestamp() });
}

export async function requestGroupDeletion(id: string, token: string) {
  const response = await fetch(`/api/groups/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (response.ok) return;

  const error = await response.json().catch(() => null);
  switch (error?.code) {
    case "group-has-other-members":
      throw new Error("Seuls les groupes dont vous êtes l’unique membre peuvent être supprimés.");
    case "group-has-data":
      throw new Error("Ce groupe contient des données et ne peut pas être supprimé.");
    case "inconsistent-membership":
      throw new Error("L’appartenance au groupe est incomplète. Le groupe a été conservé.");
    case "group-not-found":
      throw new Error("Le groupe est introuvable. Actualisez la liste.");
    case "unauthenticated":
    case "forbidden":
      throw new Error("Votre session ne permet pas de supprimer ce groupe.");
    default:
      throw new Error("La suppression est indisponible. Réessayez plus tard.");
  }
}
