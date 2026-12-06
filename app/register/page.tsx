"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { createUserWithEmailAndPassword, sendEmailVerification, updateProfile } from "firebase/auth";
import { getFirebase } from "../../src/lib/firebase";
import { firebaseAuthError } from "../../src/lib/firebaseErrors";
import { ensureProfile } from "../../src/services/profiles";
import { afterAuthentication } from "../../src/lib/invitationContinuation";
import { useAuth } from "../../src/hooks/useAuth";

export default function RegisterPage() {
  const { emailVerified } = useAuth();
  const [accountCreated, setAccountCreated] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    if (!displayName.trim()) {
      setError("Saisissez un nom affiché.");
      return;
    }

    if (password !== confirmPassword) {
      setError("Les mots de passe ne correspondent pas.");
      return;
    }

    setLoading(true);

    try {
      const firebase = getFirebase();
      if (!firebase) {
        setError("Firebase n’est pas configuré. L’accueil de démonstration reste accessible.");
        return;
      }

      const { user } = await createUserWithEmailAndPassword(firebase.auth, email.trim(), password);
      setAccountCreated(true);
      setPassword("");
      setConfirmPassword("");
      const [verification, profile] = await Promise.allSettled([
        sendEmailVerification(user),
        updateProfile(user, { displayName: displayName.trim() })
          .then(() => ensureProfile(firebase.db, user)),
      ]);

      if (verification.status === "fulfilled") {
        setSuccess("Compte créé. Vérifiez votre adresse e-mail, puis connectez-vous.");
      } else {
        setError("Compte créé. Ouvrez la page Connexion pour renvoyer l’e-mail de vérification.");
      }

      if (profile.status === "rejected") {
        setSuccess((message) => [message, "La création du profil sera retentée à la connexion."].filter(Boolean).join(" "));
      }
    } catch (error) {
      setError(firebaseAuthError(error, "Impossible de créer le compte."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="auth-page flex min-h-screen items-center justify-center px-4 py-10">
      <section className="glass-card w-full max-w-md p-6 sm:p-8">
        <div className="text-center">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-violet-500">A-Genda</p>
          <h1 className="mt-3 text-3xl font-bold text-slate-900">Créer un compte</h1>
          <p className="mt-2 text-sm text-slate-500">Rejoignez l’organisation familiale en quelques instants.</p>
        </div>

        <form className="mt-6 space-y-4" onSubmit={handleSubmit}>
          <label className="block space-y-2">
            <span className="text-sm font-semibold text-slate-700">Prénom / nom affiché</span>
            <input
              value={displayName}
              autoComplete="name"
              maxLength={120}
              onChange={(event) => setDisplayName(event.target.value)}
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm outline-none transition focus:border-violet-300 focus:bg-white focus:ring-4 focus:ring-violet-100"
              required
            />
          </label>

          <label className="block space-y-2">
            <span className="text-sm font-semibold text-slate-700">Email</span>
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm outline-none transition focus:border-violet-300 focus:bg-white focus:ring-4 focus:ring-violet-100"
              required
            />
          </label>

          <label className="block space-y-2">
            <span className="text-sm font-semibold text-slate-700">Mot de passe</span>
            <input
              type="password"
              autoComplete="new-password"
              minLength={6}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm outline-none transition focus:border-violet-300 focus:bg-white focus:ring-4 focus:ring-violet-100"
              required
            />
          </label>

          <label className="block space-y-2">
            <span className="text-sm font-semibold text-slate-700">Confirmation du mot de passe</span>
            <input
              type="password"
              autoComplete="new-password"
              minLength={6}
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm outline-none transition focus:border-violet-300 focus:bg-white focus:ring-4 focus:ring-violet-100"
              required
            />
          </label>

          {error ? <p role="alert" className="rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p> : null}
          {success ? <p role="status" className="rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{success}</p> : null}

          <button
            type="submit"
            disabled={loading || accountCreated}
            className="w-full rounded-2xl bg-violet-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-violet-200 transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-70"
          >
            {loading ? "Création..." : "Créer un compte"}
          </button>
        </form>

        {accountCreated && emailVerified ? (
          <div className="mt-4 text-center">
            <Link href={afterAuthentication()} className="font-semibold text-violet-700">Continuer avec mon compte</Link>
          </div>
        ) : null}
        <div className="mt-4 text-center text-sm text-slate-500">
          Déjà un compte ?{" "}
          <Link href="/login" className="font-semibold text-violet-700 hover:text-violet-600">
            Se connecter
          </Link>
        </div>
      </section>
    </main>
  );
}
