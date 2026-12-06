"use client";

import Link from "next/link";
import { afterAuthentication } from "../../src/lib/invitationContinuation";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { sendEmailVerification, signInWithEmailAndPassword } from "firebase/auth";
import { useAuth } from "../../src/hooks/useAuth";
import { getFirebase } from "../../src/lib/firebase";
import { firebaseAuthError } from "../../src/lib/firebaseErrors";

export default function LoginPage() {
  const router = useRouter();
  const { user, emailVerified, verificationStatus, refreshVerification } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    setLoading(true);

    try {
      const firebase = getFirebase();
      if (!firebase) {
        setError("Firebase n’est pas configuré. L’accueil de démonstration reste accessible.");
        return;
      }

      await signInWithEmailAndPassword(firebase.auth, email.trim(), password);
      const status = await refreshVerification();
      if (status !== "verified") {
        setError(status === "unverified"
          ? "Vérifiez votre adresse e-mail, puis revenez dans cet onglet."
          : "Votre session n’a pas pu être actualisée. Réessayez.");
        return;
      }

      setSuccess("Connexion réussie.");
      router.replace(afterAuthentication());
    } catch (error) {
      setError(firebaseAuthError(error, "Impossible de se connecter."));
    } finally {
      setLoading(false);
    }
  };

  const resendVerification = async () => {
    if (!user || user.emailVerified) return;
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await sendEmailVerification(user);
      setSuccess(`E-mail de vérification renvoyé à ${user.email}.`);
    } catch (error) {
      setError(firebaseAuthError(error, "Impossible de renvoyer l’e-mail de vérification."));
    } finally {
      setLoading(false);
    }
  };

  const checkVerification = async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const status = await refreshVerification();
      if (status !== "verified") {
        setError(status === "unverified"
          ? "L’adresse n’est pas encore vérifiée. Ouvrez le lien reçu par e-mail."
          : "Votre session n’a pas pu être actualisée. Réessayez.");
        return;
      }
      router.replace(afterAuthentication());
    } catch (error) {
      setError(firebaseAuthError(error, "Impossible de vérifier l’état de votre adresse e-mail."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="auth-page flex min-h-screen items-center justify-center px-4 py-10">
      <section className="glass-card w-full max-w-md p-6 sm:p-8">
        <div className="text-center">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-violet-500">A-Genda</p>
          <h1 className="mt-3 text-3xl font-bold text-slate-900">Connexion</h1>
          <p className="mt-2 text-sm text-slate-500">Accédez aux calendriers, menus et tâches de la famille.</p>
        </div>

        <form className="mt-6 space-y-4" onSubmit={handleSubmit}>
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
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm outline-none transition focus:border-violet-300 focus:bg-white focus:ring-4 focus:ring-violet-100"
              required
            />
          </label>

          {error ? <p role="alert" className="rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p> : null}
          {success ? <p role="status" className="rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{success}</p> : null}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-2xl bg-violet-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-violet-200 transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-70"
          >
            {loading ? "Connexion..." : "Se connecter"}
          </button>
        </form>

        {user && !emailVerified ? (
          <div className="mt-4 flex flex-wrap justify-center gap-3 text-sm font-semibold text-violet-700">
            <button type="button" disabled={loading} onClick={checkVerification} className="disabled:opacity-70">
              {verificationStatus === "stale" ? "Actualiser ma session" : "J’ai vérifié mon e-mail"}
            </button>
            <button type="button" disabled={loading} onClick={resendVerification} className="disabled:opacity-70">
              Renvoyer le lien
            </button>
          </div>
        ) : null}
        {user && emailVerified ? (
          <button type="button" className="mt-4 text-sm font-semibold text-violet-700" onClick={() => router.replace(afterAuthentication())}>
            Continuer avec mon compte
          </button>
        ) : null}

        <div className="mt-4 text-center text-sm text-slate-500">
          Nouveau ici ?{" "}
          <Link href="/register" className="font-semibold text-violet-700 hover:text-violet-600">
            Créer un compte
          </Link>
        </div>
      </section>
    </main>
  );
}
