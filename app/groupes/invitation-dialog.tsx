"use client";

import { useRef, useState } from "react";
import type { User } from "firebase/auth";
import type { FamilyGroup } from "../../src/services/groups";
import { invitationRequest } from "../../src/lib/invitationClient";

type Summary = { id: string; status: "pending" | "accepted" | "revoked" | "expired"; expiresAt: number };
type Share = { token: string; code: string; expiresAt: number };
const labels = { pending: "En attente", accepted: "Utilisée", revoked: "Révoquée", expired: "Expirée" };
const button = "rounded-2xl bg-violet-50 px-3 py-2 text-sm font-semibold text-violet-800 disabled:opacity-60";

function shareOrigin() {
  const configured = process.env.NEXT_PUBLIC_APP_ORIGIN;
  const url = new URL(configured || window.location.origin);
  const local = ["localhost", "127.0.0.1"].includes(url.hostname);
  if ((!configured && !local) || (!local && url.protocol !== "https:") || url.username || url.password) {
    throw new Error("L’origine de partage A-Genda n’est pas configurée.");
  }
  return url.origin;
}

export function InvitationDialog({ group, user }: { group: FamilyGroup; user: User }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const locked = useRef(false);
  const [items, setItems] = useState<Summary[]>([]);
  const [share, setShare] = useState<Share & { link: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const groupId = group.id;

  async function run(task: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try { await task(); } catch (error) {
      setError(error instanceof Error ? error.message : "Invitation indisponible.");
    } finally { locked.current = false; setBusy(false); }
  }

  async function refresh() {
    setItems(await invitationRequest<Summary[]>(user, { action: "list", groupId }));
  }

  return (
    <>
      <button type="button" className={button} onClick={() => {
        setShare(undefined);
        dialog.current?.showModal();
        void run(refresh);
      }}>Inviter un membre</button>
      <dialog ref={dialog} aria-labelledby={`invite-${groupId}`} onClose={() => setShare(undefined)} onCancel={(event) => {
        if (locked.current) event.preventDefault();
      }} className="fixed inset-x-0 bottom-0 m-0 max-h-[90dvh] w-full max-w-none overflow-auto rounded-t-3xl bg-white p-5 shadow-xl backdrop:bg-slate-900/35 sm:inset-0 sm:m-auto sm:max-w-lg sm:rounded-3xl">
        <div className="space-y-4">
          <h2 id={`invite-${groupId}`} className="break-words text-xl font-semibold">Invitations de {group.name}</h2>
          <p className="text-sm text-slate-600">Chaque invitation est valable 7 jours et utilisable une seule fois.</p>
          <button type="button" className="rounded-2xl bg-violet-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={busy} onClick={() => void run(async () => {
            const origin = shareOrigin();
            const created = await invitationRequest<Share>(user, { action: "create", groupId });
            setShare({ ...created, link: `${origin}/invitation#${created.token}` });
            await refresh();
          })}>Créer une invitation</button>
          {share ? (
            <section className="space-y-3 rounded-2xl bg-violet-50 p-4">
              <p>Code <strong className="break-all font-mono">{share.code}</strong></p>
              <div className="flex flex-wrap gap-2">
                <a className="rounded-2xl bg-white px-3 py-2 text-sm font-semibold text-violet-800"
                  href={`https://wa.me/?text=${encodeURIComponent(`Je t’invite à rejoindre notre groupe ${group.name} sur A-Genda ! ${share.link}`)}`}
                  target="_blank" rel="noopener noreferrer">Partager sur WhatsApp</a>
                {[["Copier le lien", share.link], ["Copier le code", share.code]].map(([label, value]) => (
                  <button type="button" key={label} disabled={busy} className={button} onClick={() => void run(async () => {
                    await navigator.clipboard.writeText(value);
                    setNotice("Copié dans le presse-papiers.");
                  })}>{label}</button>
                ))}
              </div>
            </section>
          ) : null}
          <ul className="space-y-2">
            {items.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 p-3 text-sm">
                <span>{labels[item.status]} · Expiration le {new Date(item.expiresAt).toLocaleDateString("fr-FR")}</span>
                {item.status === "pending" ? <button type="button" disabled={busy} className={button} onClick={() => void run(async () => {
                  await invitationRequest(user, { action: "revoke", groupId, id: item.id });
                  setShare(undefined);
                  await refresh();
                  setNotice("Invitation révoquée.");
                })}>Révoquer</button> : null}
              </li>
            ))}
          </ul>
          {busy ? <p role="status">Chargement…</p> : !items.length && !error ? <p className="text-sm text-slate-500">Aucune invitation.</p> : null}
          {notice ? <p role="status">{notice}</p> : null}
          {error ? <p role="alert" className="text-rose-800">{error}</p> : null}
          <button type="button" className={button} disabled={busy} onClick={() => { setShare(undefined); dialog.current?.close(); }}>Fermer</button>
        </div>
      </dialog>
    </>
  );
}
