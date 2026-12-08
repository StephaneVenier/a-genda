"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { User } from "firebase/auth";
import { PageHeader } from "../_components/page-header";
import { MenuImport } from "./menu-import";
import { useShopping } from "../../src/hooks/useShopping";
import { formatQuantity, shoppingCategories, shoppingLimits, shoppingUnits, summarizeShopping } from "../../src/lib/shopping";
import type { BulkScope, ShoppingFilter, ShoppingItem } from "../../src/lib/shopping";

const button = "min-h-11 rounded-xl bg-violet-100 px-3 text-sm font-semibold text-violet-900 disabled:opacity-50";
const primary = "min-h-11 rounded-xl bg-violet-700 px-3 text-sm font-semibold text-white disabled:opacity-50";
const danger = "min-h-11 rounded-xl bg-rose-100 px-3 text-sm font-semibold text-rose-950 disabled:opacity-50";
const field = "block min-h-11 w-full min-w-0 rounded-xl bg-slate-100 p-2 text-sm";
const filterLabels = { all: "Tous", remaining: "À acheter", purchased: "Achetés" } as const;
const messages: Record<string, string> = {
  "invalid-fields": "Vérifiez le nom, la quantité et les autres champs.",
  "item-changed": "Cet article a changé. Fermez la fenêtre puis rouvrez-le.",
  "shopping-changed": "Les articles concernés ont changé. Actualisez le décompte avant de confirmer.",
  "item-missing": "Cet article a déjà été supprimé.",
  "shopping-limit": "Limite de 200 articles. Supprimez des articles individuellement pour libérer de la place.",
  forbidden: "Vous n’avez plus accès à ce groupe.",
  unauthenticated: "Reconnectez-vous pour continuer.",
};
type Modal = { kind: "edit"; item?: ShoppingItem } | { kind: "delete"; item: ShoppingItem } | { kind: "bulk"; scope: BulkScope };
type Result = { count?: number; fingerprint?: string; removed?: number };

export function ShoppingList({ groupId, groupName, user }: {
  groupId: string; groupName: string; user: Pick<User, "getIdToken">;
}) {
  const [attempt, setAttempt] = useState(0);
  const state = useShopping(groupId, attempt);
  const [filter, setFilter] = useState<ShoppingFilter>("all");
  const [quick, setQuick] = useState("");
  const [quickBusy, setQuickBusy] = useState(false);
  const quickPending = useRef(false);
  const quickInput = useRef<HTMLInputElement>(null);
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());
  const statusPending = useRef(new Set<string>());
  const [notice, setNotice] = useState("");
  const [showImport, setShowImport] = useState(false);
  const [error, setError] = useState("");
  const [modal, setModal] = useState<Modal>();
  const [preview, setPreview] = useState<Result>();
  const [modalError, setModalError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const items = state?.items ?? [];
  const totals = summarizeShopping(items);
  const available = Boolean(state && !state.error);
  const canAdd = available && totals.total < shoppingLimits.items;
  const visible = items.filter((item) => filter === "all" || item.purchased === (filter === "purchased"));

  useEffect(() => {
    const element = dialog.current;
    if (!modal || !element) return;
    element.showModal();
    return () => element.close();
  }, [modal]);

  async function send(command: object): Promise<Result> {
    const response = await fetch(`/api/groups/${encodeURIComponent(groupId)}/shopping`, {
      method: "POST",
      headers: { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": "application/json" },
      body: JSON.stringify(command),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(messages[body?.code] ?? "Action indisponible. Réessayez.");
    return body;
  }
  async function addQuick(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canAdd || quickPending.current || !quick.trim()) return;
    quickPending.current = true;
    setQuickBusy(true);
    setError("");
    try { await send({ action: "create", details: { name: quick } }); setQuick(""); setNotice("Article ajouté."); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Ajout impossible."); }
    finally { quickPending.current = false; setQuickBusy(false); quickInput.current?.focus(); }
  }
  async function toggle(item: ShoppingItem, purchased: boolean) {
    if (!available || statusPending.current.has(item.id)) return;
    statusPending.current.add(item.id);
    setPendingIds(new Set(statusPending.current));
    setError("");
    try { await send({ action: "status", id: item.id, purchased }); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Modification impossible."); }
    finally { statusPending.current.delete(item.id); setPendingIds(new Set(statusPending.current)); }
  }
  function open(next: Modal) {
    setPreview(undefined); setModalError(""); setNotice(""); setModal(next);
  }
  async function action(command: object, success?: string) {
    if (pending.current || !available) return;
    pending.current = true; setBusy(true); setModalError("");
    try {
      const result = await send(command);
      if (!success) setPreview(result);
      else {
        setNotice(result.removed === undefined ? success : `${result.removed} article(s) supprimé(s).`);
        setModal(undefined);
      }
    } catch (failure) {
      setPreview(undefined);
      setModalError(failure instanceof Error ? failure.message : "Action indisponible.");
    } finally { pending.current = false; setBusy(false); }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!modal || modal.kind !== "edit") return;
    const data = new FormData(event.currentTarget);
    const quantity = data.get("quantity");
    const details = { name: data.get("name"), quantity: quantity ? Number(quantity) : null,
      unit: data.get("unit") || null, category: data.get("category"), notes: data.get("notes") };
    void action(modal.item ? { action: "update", id: modal.item.id, revision: modal.item.detailsRevision, details }
      : { action: "create", details }, modal.item ? "Article modifié." : "Article ajouté.");
  }

  return <main className="mx-auto max-w-6xl min-w-0 space-y-3 p-3 sm:p-6">
    <PageHeader title="Liste de courses" subtitle={groupName} action={<button type="button" className={button}
      disabled={!available || state?.incomplete} onClick={() => setShowImport(true)}>Générer depuis les menus</button>} />
    <section className="glass-card space-y-2 p-3" aria-label="Ajout et progression">
      <form className="flex flex-wrap items-end gap-1.5" onSubmit={(event) => void addQuick(event)}>
        <label className="min-w-0 flex-1 text-xs font-semibold">Ajout rapide
          <input ref={quickInput} className={field} required maxLength={shoppingLimits.name} value={quick} readOnly={quickBusy}
            placeholder="Ex. lait" onChange={(event) => setQuick(event.target.value)} />
        </label>
        <button className={primary} type="submit" disabled={!canAdd || quickBusy}>Ajouter</button>
        <button className={button} type="button" disabled={!canAdd} onClick={() => open({ kind: "edit" })}>Ajout détaillé</button>
      </form>
      {available ? <div className="space-y-1">
        <p className="text-sm">{totals.total} articles {state?.incomplete ? "chargés " : ""}· {totals.purchased} achetés · {totals.remaining} restants</p>
        <progress aria-label={state?.incomplete ? "Progression des articles chargés" : "Progression de la liste"}
          value={totals.progress} max={100} className="block h-2 w-full accent-violet-700" />
      </div> : null}
      <div role="group" aria-label="Filtrer les courses" className="flex flex-wrap gap-1.5">
        {(Object.keys(filterLabels) as ShoppingFilter[]).map((key) => <button key={key} type="button" aria-pressed={filter === key}
          className={filter === key ? primary : button} onClick={() => setFilter(key)}>{filterLabels[key]}</button>)}
      </div>
    </section>
    {notice ? <p role="status" className="text-sm text-emerald-900">{notice}</p> : null}
    {error ? <p role="alert" className="rounded-xl bg-rose-50 p-2 text-sm text-rose-950">{error}</p> : null}
    {!state ? <p role="status">Chargement des courses…</p> : state.error ? <p role="alert" className="text-sm text-rose-950">
      {state.error} <button type="button" className={button} onClick={() => setAttempt((value) => value + 1)}>Réessayer</button>
    </p> : null}
    {state?.incomplete ? <p role="alert" className="rounded-xl bg-amber-50 p-2 text-sm text-amber-950">
      Liste incomplète : seuls les 200 premiers articles sont affichés. Les suppressions collectives sont désactivées.
    </p> : available && totals.total === shoppingLimits.items ? <p className="text-sm">La limite de 200 articles est atteinte.</p> : null}
    {available && !visible.length ? <p className="glass-card p-3 text-sm">
      {state?.incomplete ? "Aucun des articles chargés ne correspond au filtre." : totals.total ? "Aucun article pour ce filtre." : "La liste est vide. Ajoutez un premier article."}
    </p> : null}
    <div className="grid items-start gap-2 md:grid-cols-2">
      {(Object.entries(shoppingCategories) as [ShoppingItem["category"], typeof shoppingCategories[ShoppingItem["category"]]][]).map(([category, [label, style, icon]]) => {
        const entries = visible.filter((item) => item.category === category);
        if (!entries.length) return null;
        return <section key={category} className="glass-card min-w-0 overflow-hidden">
          <h2 className={`px-3 py-1.5 text-sm font-semibold ${style}`}><span aria-hidden="true">{icon} </span>{label}</h2>
          <ul className="divide-y divide-slate-100">{entries.map((item) => <li key={item.id} className="flex min-w-0 items-center gap-1 px-1">
            <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 px-2 py-1">
              <input aria-label={item.name} type="checkbox" className="size-5 shrink-0 accent-violet-700" checked={item.purchased}
                disabled={pendingIds.has(item.id)} onChange={(event) => void toggle(item, event.target.checked)} />
              <span className="min-w-0 text-sm wrap-anywhere">
                <span className={item.purchased ? "line-through" : ""}>{item.name}</span>
                <span className="ml-1 font-semibold text-violet-950">{formatQuantity(item.quantity, item.unit)}</span>
                {item.source === "menu" ? <span className="ml-1 rounded bg-violet-100 px-1 text-xs text-violet-900">Menus</span> : null}
                {item.notes ? <span className="block whitespace-pre-wrap text-xs text-slate-600">{item.notes}</span> : null}
              </span>
            </label>
            <button type="button" className="size-11 shrink-0 rounded-xl text-lg font-bold text-violet-900 hover:bg-violet-100"
              aria-label={`Modifier ${item.name}`} onClick={() => open({ kind: "edit", item })}>⋯</button>
          </li>)}</ul>
        </section>;
      })}
    </div>
    {available && totals.total ? <section aria-label="Suppressions" className="flex flex-wrap items-center justify-between gap-2 border-t border-violet-100 pt-2">
      <button type="button" className={button} disabled={!totals.purchased || state?.incomplete} onClick={() => open({ kind: "bulk", scope: "purchased" })}>
        Supprimer les articles achetés ({totals.purchased})
      </button>
      <button type="button" className={danger} disabled={state?.incomplete} onClick={() => open({ kind: "bulk", scope: "all" })}>Vider la liste</button>
    </section> : null}
    {modal ? <dialog ref={dialog} aria-labelledby="shopping-dialog-title" onCancel={(event) => {
      event.preventDefault(); if (!pending.current) setModal(undefined);
    }} className="fixed inset-x-0 bottom-0 m-0 max-h-[90dvh] w-full max-w-none overflow-auto rounded-t-3xl bg-white p-4 shadow-xl backdrop:bg-slate-900/35 sm:inset-0 sm:m-auto sm:max-w-md sm:rounded-3xl">
      <h2 id="shopping-dialog-title" className="mb-2 text-lg font-semibold">
        {modal.kind === "edit" ? modal.item ? "Modifier l’article" : "Ajouter un article"
          : modal.kind === "delete" ? "Supprimer cet article" : modal.scope === "all" ? "Vider la liste" : "Supprimer les articles achetés"}
      </h2>
      {modal.kind === "edit" ? <form id="shopping-editor" className="space-y-2 text-sm" onSubmit={submit}>
        <label className="block">Nom<input name="name" className={field} required maxLength={shoppingLimits.name} defaultValue={modal.item?.name} /></label>
        <div className="grid grid-cols-2 gap-2">
          <label className="min-w-0">Quantité (facultative)<input name="quantity" className={field} type="number" step="any"
            min={shoppingLimits.minQuantity} max={shoppingLimits.maxQuantity} defaultValue={modal.item?.quantity ?? ""} /></label>
          <label className="min-w-0">Unité<select name="unit" className={field} defaultValue={modal.item?.unit ?? ""}>
            <option value="">Aucune</option>{Object.entries(shoppingUnits).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
          </select></label>
        </div>
        <label className="block">Catégorie<select name="category" className={field} defaultValue={modal.item?.category ?? "other"}>
          {Object.entries(shoppingCategories).map(([id, [label]]) => <option value={id} key={id}>{label}</option>)}
        </select></label>
        <label className="block">Note (facultative)<textarea name="notes" rows={2} className={field} maxLength={shoppingLimits.notes} defaultValue={modal.item?.notes} /></label>
      </form> : <p className="text-sm wrap-anywhere">
        {modal.kind === "delete" ? `Supprimer définitivement « ${modal.item.name} » ?` :
          preview ? preview.count ? `Supprimer définitivement ${preview.count} article(s) ?` : "Aucun article concerné."
            : modal.scope === "all" ? "Cette action concerne aussi les articles non achetés. Vérifiez le décompte avant de confirmer."
              : "Les articles non achetés seront conservés. Vérifiez le décompte avant de confirmer."}
      </p>}
      {modalError || state?.error ? <p role="alert" className="mt-2 text-sm text-rose-950">{modalError || state?.error}</p> : null}
      <div className="mt-3 flex flex-wrap justify-end gap-1.5">
        <button type="button" className={button} disabled={busy} onClick={() => setModal(undefined)}>Annuler</button>
        {modal.kind === "edit" ? <>
          {modal.item ? <button type="button" className={danger} disabled={busy || !available}
            onClick={() => modal.item && open({ kind: "delete", item: modal.item })}>Supprimer</button> : null}
          <button type="submit" form="shopping-editor" className={primary} disabled={busy || !available}>Enregistrer</button>
        </> : modal.kind === "delete" ? <button type="button" className={danger} disabled={busy || !available} onClick={() =>
          void action({ action: "delete", id: modal.item.id, revision: modal.item.revision }, "Article supprimé.")}>Confirmer la suppression</button>
          : preview?.count ? <button type="button" className={danger} disabled={busy || !available || state?.incomplete} onClick={() =>
            void action({ action: "clear", scope: modal.scope, fingerprint: preview.fingerprint }, "Articles supprimés.")}>Confirmer la suppression</button>
            : <button type="button" className={button} disabled={busy || !available || state?.incomplete} onClick={() =>
              void action({ action: "preview", scope: modal.scope })}>{preview || modalError ? "Actualiser le décompte" : "Vérifier le décompte"}</button>}
      </div>
    </dialog> : null}
    {showImport ? <MenuImport groupId={groupId} user={user} close={() => setShowImport(false)} onAdded={(added) => {
      setNotice(`${added} article(s) ajouté(s) depuis les menus.`); setShowImport(false);
    }} /> : null}
  </main>;
}
