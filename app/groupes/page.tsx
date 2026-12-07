"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { InvitationDialog } from "./invitation-dialog";
import { MemberActions } from "./member-actions";
import { FamilyProfiles } from "./family-profiles";
import { rememberInvitation } from "../../src/lib/invitationContinuation";
import type { FormEvent } from "react";
import { PageHeader } from "../_components/page-header";
import { useAuth } from "../../src/hooks/useAuth";
import { useGroups } from "../../src/hooks/useGroups";
import { getFirebase } from "../../src/lib/firebase";
import { createGroup, groupColors, groupIcons, requestGroupDeletion, roleLabels, updateGroup } from "../../src/services/groups";
import type { FamilyGroup, GroupSettings } from "../../src/services/groups";

const initialSettings: GroupSettings = { name: "", description: "", color: "violet", icon: "home" };
const primary = "rounded-2xl bg-violet-600 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-violet-700 disabled:opacity-60";
const secondary = "rounded-2xl bg-violet-50 px-4 py-2 text-sm font-semibold text-violet-800 hover:bg-violet-100 disabled:opacity-60";
const field = "mt-1 block w-full rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2";
const iconLabels = { home: "Maison", heart: "Cœur", tree: "Plante", star: "Étoile" };

export default function GroupesPage() {
  return <Suspense fallback={<p role="status" className="p-4">Chargement des groupes…</p>}><GroupsContent /></Suspense>;
}

function GroupsContent() {
  const router = useRouter();
  const createRequested = useSearchParams().get("create") === "1";
  const [codeError, setCodeError] = useState("");
  const { user, profile } = useAuth();
  const { groups, activeGroup, loading, error, setActiveGroup, retry } = useGroups();
  const dialog = useRef<HTMLDialogElement>(null);
  const deleteDialog = useRef<HTMLDialogElement>(null);
  const deletionPending = useRef(false);
  const [deleting, setDeleting] = useState<FamilyGroup | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [deleteName, setDeleteName] = useState("");
  const [editing, setEditing] = useState<FamilyGroup | null>(null);
  const [settings, setSettings] = useState(initialSettings);
  const [saving, setSaving] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [formError, setFormError] = useState("");
  const [selectionError, setSelectionError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!createRequested) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("create") !== "1") return;
    dialog.current?.showModal();
    url.searchParams.delete("create");
    window.history.replaceState(null, "", url);
  }, [createRequested]);

  function openForm(group: FamilyGroup | null = null) {
    setEditing(group);
    setSettings(group ? { name: group.name, description: group.description, color: group.color, icon: group.icon } : initialSettings);
    setFormError("");
    setNotice("");
    dialog.current?.showModal();
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const firebase = getFirebase();
    const name = settings.name.trim();
    if (!name) {
      setFormError("Saisissez un nom pour le groupe.");
      return;
    }
    if (!firebase || !user) return;
    setSaving(true);
    setFormError("");
    try {
      const values = { ...settings, name, description: settings.description.trim() };
      if (editing) {
        await updateGroup(firebase.db, editing.id, values);
      } else {
        const displayName = (profile?.displayName || user.displayName || user.email?.split("@")[0] || "Propriétaire").slice(0, 120);
        await createGroup(firebase.db, user.uid, displayName, values);
      }
      dialog.current?.close();
      setNotice(editing ? "Groupe modifié." : "Groupe créé.");
    } catch {
      setFormError("Impossible d’enregistrer le groupe. Vérifiez votre connexion et vos droits.");
    } finally {
      setSaving(false);
    }
  }

  async function selectGroup(id: string) {
    setSelectionError("");
    setSelecting(true);
    try {
      await setActiveGroup(id);
    } catch {
      setSelectionError("Impossible de mémoriser ce groupe.");
    } finally {
      setSelecting(false);
    }
  }

  function confirmDeletion(group: FamilyGroup) {
    setDeleting(group);
    setDeleteName("");
    setDeleteError("");
    setNotice("");
    deleteDialog.current?.showModal();
  }

  async function removeGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || !deleting || deleteName !== deleting.name || deletionPending.current) return;
    deletionPending.current = true;
    setDeleteBusy(true);
    setDeleteError("");
    try {
      await requestGroupDeletion(deleting.id, await user.getIdToken(), deleteName);
      deleteDialog.current?.close();
      setNotice(`Le groupe « ${deleting.name} » a été supprimé.`);
    } catch (error) {
      setDeleteError(error instanceof Error && error.name === "Error"
        ? error.message
        : "Suppression impossible. Vérifiez votre connexion et réessayez.");
    } finally {
      deletionPending.current = false;
      setDeleteBusy(false);
    }
  }

  return (
    <main className="min-h-screen px-4 py-4 text-slate-900 sm:px-6 lg:px-8 lg:py-6">
      <div className="mx-auto max-w-7xl space-y-6">
        <PageHeader title="Mes groupes familiaux" subtitle="Retrouvez vos groupes et leurs membres."
          action={<button type="button" className={primary} onClick={() => openForm()}>+ Créer un groupe</button>}
        />
        {loading ? <p role="status" className="glass-card p-5">Chargement des groupes…</p> : null}
        {error || selectionError ? (
          <div className="rounded-2xl bg-rose-50 p-4 text-rose-800">
            <p role="alert">{selectionError || error}</p>
            <button type="button" className="mt-2 text-sm font-semibold underline" onClick={() => { setSelectionError(""); retry(); }}>
              Réessayer
            </button>
          </div>
        ) : null}
        {notice ? <p role="status" className="rounded-2xl bg-emerald-50 p-4 text-emerald-800">{notice}</p> : null}
        <form className="glass-card flex flex-wrap items-end gap-3 p-4" onSubmit={(event) => {
          event.preventDefault();
          const code = String(new FormData(event.currentTarget).get("code") ?? "").trim();
          try {
            rememberInvitation(code);
            router.push("/invitation");
          } catch {
            setCodeError("Le stockage de cet onglet est indisponible.");
          }
        }}>
          <label className="min-w-0 flex-1 text-sm font-semibold">Code d’invitation
            <input name="code" className={field} required maxLength={40} autoComplete="off" />
          </label>
          <button type="submit" className={secondary}>Ouvrir l’invitation</button>
          {codeError ? <p role="alert" className="w-full text-sm text-rose-800">{codeError}</p> : null}
        </form>
        {!loading && !error && groups.length === 0 ? (
          <section className="glass-card space-y-3 p-5">
            <h2 className="text-xl font-semibold">Vous n’avez pas encore de groupe</h2>
            <button type="button" className={primary} onClick={() => openForm()}>Créer mon premier groupe</button>
          </section>
        ) : null}

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,420px)]">
          <div className="space-y-4">
            {groups.map((group) => {
              const isActive = group.id === activeGroup?.id;
              return (
                <section key={group.id} className="glass-card space-y-3 p-5">
                  <div className="flex items-start gap-3">
                    <span aria-hidden="true" className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl ${groupColors[group.color].tone}`}>{groupIcons[group.icon]}</span>
                    <div className="min-w-0 flex-1">
                      <h2 className="break-words text-xl font-semibold">{group.name}</h2>
                      <p className="text-sm text-slate-600">{roleLabels[group.role]} · {group.members.length} {group.members.length === 1 ? "membre" : "membres"}</p>
                    </div>
                    {isActive ? <span className="rounded-full bg-violet-100 px-3 py-1 text-xs font-semibold text-violet-800">Actif</span> : null}
                  </div>
                  {group.description ? <p className="break-words text-sm text-slate-600">{group.description}</p> : null}
                  <div className="flex flex-wrap gap-2">
                    {!isActive ? <button type="button" disabled={selecting} onClick={() => void selectGroup(group.id)} className={secondary}>Activer et voir les membres</button> : null}
                    {group.role !== "member" ? <button type="button" onClick={() => openForm(group)} className={secondary}>Modifier</button> : null}
                    {user && group.role !== "member" ? <InvitationDialog group={group} user={user} /> : null}
                    {group.role === "owner" && group.ownerId === user?.uid ? (
                      <button type="button" onClick={() => confirmDeletion(group)} className="rounded-2xl bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-800 hover:bg-rose-100">
                        Supprimer le groupe
                      </button>
                    ) : null}
                  </div>
                </section>
              );
            })}
          </div>
          {activeGroup ? (
            <div className="min-w-0 space-y-4">
            <section className="glass-card h-fit space-y-3 p-5">
              <h2 className="break-words text-xl font-semibold">Membres de {activeGroup.name}</h2>
              <ul className="space-y-2">
                {activeGroup.members.map((member) => (
                  <li key={member.uid} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-violet-50 px-4 py-3">
                    <span className="min-w-0 break-words font-medium">{member.displayName || "Membre"}{member.uid === user?.uid ? " (vous)" : ""}</span>
                    <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-violet-800">{roleLabels[member.role]}</span>
                    {user ? <MemberActions key={activeGroup.id} group={activeGroup} member={member} user={user} onSuccess={setNotice} /> : null}
                  </li>
                ))}
              </ul>
            </section>
            <FamilyProfiles key={activeGroup.id} groupId={activeGroup.id} canManage={activeGroup.role !== "member"} />
            </div>
          ) : null}
        </div>
      </div>

      <dialog ref={deleteDialog} aria-labelledby="group-delete-title" aria-describedby="group-delete-description"
        onCancel={(event) => { if (deletionPending.current) event.preventDefault(); }}
        className="fixed inset-x-0 bottom-0 m-0 max-h-[90dvh] w-full max-w-none overflow-auto rounded-t-3xl bg-white p-5 shadow-xl backdrop:bg-slate-900/35 sm:inset-0 sm:m-auto sm:max-w-lg sm:rounded-3xl">
        <h2 id="group-delete-title" className="break-words text-xl font-semibold">Supprimer « {deleting?.name} » ?</h2>
        <p id="group-delete-description" className="mt-3 text-sm text-slate-600">
          Cette action est irréversible et retirera l’accès à tous les membres. Seuls les groupes sans données métier peuvent être supprimés.
        </p>
        <form onSubmit={removeGroup} className="mt-4 space-y-4">
          <label className="block text-sm font-semibold">Saisissez le nom exact du groupe
            <input className={field} value={deleteName} onChange={(event) => setDeleteName(event.target.value)} autoComplete="off" disabled={deleteBusy} required />
          </label>
          {deleteError ? <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{deleteError}</p> : null}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" autoFocus disabled={deleteBusy} onClick={() => deleteDialog.current?.close()} className={secondary}>Annuler</button>
            <button type="submit" disabled={deleteBusy || deleteName !== deleting?.name} className="rounded-2xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800 disabled:opacity-60">
              {deleteBusy ? "Suppression…" : "Supprimer définitivement"}
            </button>
          </div>
        </form>
      </dialog>

      <dialog ref={dialog} aria-labelledby="group-form-title" onCancel={(event) => { if (saving) event.preventDefault(); }}
        className="fixed inset-x-0 bottom-0 m-0 max-h-[90dvh] w-full max-w-none overflow-auto rounded-t-3xl bg-white p-5 shadow-xl backdrop:bg-slate-900/35 sm:inset-0 sm:m-auto sm:max-w-lg sm:rounded-3xl">
        <h2 id="group-form-title" className="text-xl font-semibold">{editing ? "Modifier le groupe" : "Créer un groupe"}</h2>
        <form onSubmit={save} className="mt-4 space-y-4 text-sm">
          <label className="block font-medium">Nom
            <input required maxLength={80} className={field} value={settings.name} onChange={(event) => setSettings({ ...settings, name: event.target.value })} />
          </label>
          <label className="block font-medium">Description facultative
            <textarea rows={3} maxLength={500} className={field} value={settings.description} onChange={(event) => setSettings({ ...settings, description: event.target.value })} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="min-w-0 font-medium">Couleur
              <select className={field} value={settings.color} onChange={(event) => setSettings({ ...settings, color: event.target.value as GroupSettings["color"] })}>
                {Object.entries(groupColors).map(([id, color]) => <option key={id} value={id}>{color.label}</option>)}
              </select>
            </label>
            <label className="min-w-0 font-medium">Icône
              <select className={field} value={settings.icon} onChange={(event) => setSettings({ ...settings, icon: event.target.value as GroupSettings["icon"] })}>
                {Object.entries(iconLabels).map(([id, label]) => <option key={id} value={id}>{groupIcons[id as GroupSettings["icon"]]} {label}</option>)}
              </select>
            </label>
          </div>
          {formError ? <p role="alert" className="rounded-xl bg-rose-50 p-3 text-rose-800">{formError}</p> : null}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" disabled={saving} onClick={() => dialog.current?.close()} className={secondary}>Annuler</button>
            <button type="submit" disabled={saving} className={primary}>{saving ? "Enregistrement…" : editing ? "Enregistrer" : "Créer le groupe"}</button>
          </div>
        </form>
      </dialog>
    </main>
  );
}
