import { FirebaseError } from "firebase/app";

export function firebaseAuthError(error: unknown, fallback: string) {
  if (!(error instanceof FirebaseError)) return fallback;

  switch (error.code) {
    case "auth/invalid-credential":
    case "auth/user-not-found":
    case "auth/wrong-password":
      return "Adresse e-mail ou mot de passe incorrect.";
    case "auth/email-already-in-use":
      return "Cette adresse e-mail est déjà utilisée. Essayez de vous connecter.";
    case "auth/weak-password":
      return "Le mot de passe ne respecte pas les exigences de sécurité.";
    case "auth/invalid-email":
      return "Saisissez une adresse e-mail valide.";
    case "auth/too-many-requests":
      return "Trop de tentatives. Réessayez dans quelques minutes.";
    case "auth/network-request-failed":
      return "Connexion à Firebase impossible. Vérifiez votre accès Internet.";
    default:
      return fallback;
  }
}
