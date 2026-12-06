import type { User } from "firebase/auth";

type Request =
  | { action: "list" | "create"; groupId: string }
  | { action: "revoke"; groupId: string; id: string }
  | { action: "inspect" | "accept"; secret: string };

export async function invitationRequest<T>(user: User, body: Request): Promise<T> {
  const response = await fetch("/api/invitations", {
    method: "POST",
    headers: { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    referrerPolicy: "no-referrer",
  });
  const result = await response.json();
  if (!response.ok) {
    const messages: Record<string, string> = {
      invalid: "Code ou lien d’invitation invalide.",
      accepted: "Cette invitation a déjà été utilisée.",
      revoked: "Cette invitation a été révoquée.",
      expired: "Cette invitation a expiré.",
      "group-unavailable": "Ce groupe est indisponible.",
      "already-member": "Vous êtes déjà membre de ce groupe.",
      "verification-required": "Vérifiez votre adresse e-mail avant de continuer.",
      "rate-limit": "Trop de tentatives. Réessayez dans quelques minutes.",
      "invitation-limit": "Ce groupe a atteint la limite de 100 invitations.",
      "profile-required": "Votre profil n’est pas encore disponible. Réessayez ou réparez-le depuis Profil.",
      forbidden: "Vous n’avez pas les droits nécessaires.",
      unauthenticated: "Reconnectez-vous pour continuer.",
    };
    throw new Error(Object.hasOwn(messages, result?.code) ? messages[result.code] : "Service d’invitation indisponible.");
  }
  return result as T;
}
