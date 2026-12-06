"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { forgetInvitation, pendingInvitation, rememberInvitation } from "../../src/lib/invitationContinuation";
import { invitationRequest } from "../../src/lib/invitationClient";

const button = "rounded-2xl bg-violet-600 px-4 py-3 text-sm font-semibold text-white disabled:opacity-60";

export default function InvitationPage() {
  const { user, loading, emailVerified, verificationStatus, refreshVerification } = useAuth();
  const router = useRouter();
  const [secret, setSecret] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [group, setGroup] = useState("");
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const attempt = useRef(false);

  useEffect(() => {
    const fragment = window.location.hash.slice(1);
    if (fragment) window.history.replaceState(null, "", "/invitation");
    const valid = /^[A-Za-z0-9_-]{43}$/.test(fragment);
    if (valid) {
      try { rememberInvitation(fragment); } catch { /* The fragment still works in this render. */ }
    } else if (fragment) {
      try { forgetInvitation(); } catch { /* Storage may be disabled. */ }
    }
    queueMicrotask(() => {
      setSecret(fragment ? (valid ? fragment : null) : pendingInvitation());
      setReady(true);
    });
  }, []);

  async function inspect() {
    if (!user || !secret || attempt.current) return;
    attempt.current = true;
    setChecking(true);
    setError("");
    try {
      const { groupName } = await invitationRequest<{ groupName: string }>(user, { action: "inspect", secret });
      setGroup(groupName);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Invitation indisponible.");
    } finally {
      setChecking(false);
      attempt.current = false;
    }
  }

  async function accept() {
    if (!user || !secret || attempt.current) return;
    attempt.current = true;
    setAccepting(true);
    setError("");
    try {
      await invitationRequest(user, { action: "accept", secret });
      try { forgetInvitation(); } catch { /* Storage may be disabled. */ }
      router.replace("/");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Invitation indisponible.");
    } finally {
      setAccepting(false);
      attempt.current = false;
    }
  }

  return (
    <main className="auth-page mx-auto max-w-lg px-4 py-10">
      <section className="glass-card space-y-4 p-6">
        <h1 className="text-2xl font-semibold">Invitation A-Genda</h1>
        {!ready || loading ? <p role="status">Chargement…</p> : !secret ? (
          <p>Cette invitation est introuvable. Ouvrez le lien reçu ou saisissez le code dans Groupes.</p>
        ) : !user || !emailVerified ? (
          <>
            <p>{user
              ? verificationStatus === "stale"
                ? "Votre session doit être actualisée avant de consulter l’invitation."
                : "Vérifiez votre adresse e-mail, puis revenez dans cet onglet."
              : "Connectez-vous ou créez un compte pour consulter l’invitation."}</p>
            <div className="flex flex-wrap gap-2">
              <Link className={button} href="/login">Connexion</Link>
              {user ? <button type="button" className={button} disabled={checking} onClick={async () => {
                setChecking(true);
                try { await refreshVerification(); } finally { setChecking(false); }
              }}>{checking ? "Actualisation…" : "Actualiser ma session"}</button> : null}
              {!user ? <Link className="rounded-2xl bg-violet-50 px-4 py-3 text-violet-800" href="/register">Créer un compte</Link> : null}
            </div>
          </>
        ) : (
          <>
            {group ? <p>Vous êtes invité à rejoindre <strong>{group}</strong>.</p> : null}
            {error ? <p role="alert" className="rounded-xl bg-rose-50 p-3 text-rose-800">{error}</p> : null}
            <div className="flex flex-wrap gap-2">
              {group ? <button type="button" className={button} onClick={accept} disabled={accepting}>{accepting ? "Acceptation…" : "Rejoindre le groupe"}</button>
                : <button type="button" className={button} onClick={inspect} disabled={checking}>{checking ? "Vérification…" : "Voir l’invitation"}</button>}
              <button type="button" disabled={accepting || checking} className="rounded-2xl bg-violet-50 px-4 py-3 text-violet-800" onClick={() => {
                try { forgetInvitation(); } catch { /* Storage may be disabled. */ }
                router.replace("/groupes");
              }}>Refuser</button>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
