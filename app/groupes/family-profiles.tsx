"use client";

import { useRef, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { useCalendarData } from "../../src/hooks/useCalendarData";
import { profileColors } from "../../src/lib/calendarModel";
import type { FamilyProfile } from "../../src/lib/calendarModel";
import { saveCalendar } from "../../src/lib/calendarClient";

const colors = { violet: "bg-violet-100", blue: "bg-blue-100", green: "bg-green-100", pink: "bg-pink-100", orange: "bg-orange-100" };
const labels = { violet: "Violet", blue: "Bleu", green: "Vert", pink: "Rose", orange: "Orange" };
const button = "min-h-11 rounded-xl bg-violet-100 px-3 text-sm font-semibold text-violet-900 disabled:opacity-60";

export function FamilyProfiles({ groupId, canManage }: { groupId: string; canManage: boolean }) {
  const { user } = useAuth();
  const { profiles } = useCalendarData(groupId);
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef(false);
  const [selected, setSelected] = useState<FamilyProfile | null>(null);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [formOpen, setFormOpen] = useState(false);

  function open(profile: FamilyProfile | null) {
    setSelected(profile);
    setRevision((value) => value + 1);
    setError("");
    setFormOpen(true);
    dialog.current?.showModal();
  }

  async function save(values: object, profile?: FamilyProfile) {
    if (!user || !canManage || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await saveCalendar(user, groupId, "familyProfiles", profile ? "update" : "create", profile?.id, values);
      dialog.current?.close();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Action indisponible.");
    } finally { pending.current = false; setBusy(false); }
  }

  return (
    <section className="glass-card space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">Profils familiaux</h2>
        {canManage ? <button className={button} type="button" disabled={busy} onClick={() => open(null)}>Ajouter un profil</button> : null}
      </div>
      {!profiles ? <p role="status">Chargement…</p> : profiles.error ? <p role="alert">Impossible de charger les profils.</p>
        : !profiles.items.length ? <p className="text-sm text-slate-600">Aucun profil familial.</p> : null}
      {error && !formOpen ? <p role="alert" className="text-sm text-rose-800">{error}</p> : null}
      <ul className="space-y-2">
        {profiles?.items.map((profile) => (
          <li key={profile.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-2">
            <span className={`grid size-9 shrink-0 place-items-center rounded-full ${colors[profile.color]}`}>{profile.avatar || profile.displayName[0].toUpperCase()}</span>
            <span className="min-w-0 flex-1 break-words"><strong>{profile.displayName}</strong><br />
              <span className="text-xs text-slate-600">Sans compte{profile.archived ? " · Archivé" : ""}</span>
            </span>
            {canManage ? <details className="text-sm">
              <summary className="flex min-h-11 cursor-pointer items-center px-2 font-semibold text-violet-900" aria-label={`Actions pour ${profile.displayName}`}>Actions</summary>
              <div className="flex flex-wrap gap-1">
                <button className={button} type="button" disabled={busy} onClick={() => open(profile)}>Modifier</button>
                <button className={button} type="button" disabled={busy} onClick={() => void save({ ...profile, archived: !profile.archived }, profile)}>
                  {profile.archived ? "Restaurer" : "Archiver"}
                </button>
              </div>
            </details> : null}
          </li>
        ))}
      </ul>
      <dialog ref={dialog} aria-labelledby="family-profile-title" onClose={() => setFormOpen(false)} onCancel={(event) => { if (pending.current) event.preventDefault(); }}
        className="fixed inset-x-0 bottom-0 m-0 max-h-[90dvh] w-full max-w-none overflow-auto rounded-t-3xl bg-white p-5 shadow-xl backdrop:bg-slate-900/35 sm:inset-0 sm:m-auto sm:max-w-md sm:rounded-3xl">
        <h3 id="family-profile-title" className="font-semibold">{selected ? "Modifier le profil" : "Créer un profil familial"}</h3>
        <form key={revision} className="mt-3 space-y-3 text-sm" onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          void save({ displayName: form.get("name"), color: form.get("color"),
            avatar: form.get("avatar"), archived: selected?.archived ?? false }, selected ?? undefined);
        }}>
          <label className="block">Prénom <input name="name" required maxLength={80} defaultValue={selected?.displayName} className="block w-full rounded-xl bg-slate-100 p-2" /></label>
          <label className="block">Avatar (facultatif) <input name="avatar" maxLength={12} defaultValue={selected?.avatar} className="block w-full rounded-xl bg-slate-100 p-2" /></label>
          <label className="block">Couleur <select name="color" defaultValue={selected?.color ?? "violet"} className="block w-full rounded-xl bg-slate-100 p-2">
            {profileColors.map((color) => <option key={color} value={color}>{labels[color]}</option>)}
          </select></label>
          {error ? <p role="alert" className="text-rose-800">{error}</p> : null}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={button} disabled={busy} onClick={() => dialog.current?.close()}>Annuler</button>
            <button type="submit" className={button} disabled={busy}>{busy ? "Enregistrement…" : "Enregistrer"}</button>
          </div>
        </form>
      </dialog>
    </section>
  );
}
