"use client";

import { useEffect, useRef, useState } from "react";
import type { User } from "firebase/auth";
import { currentMealDate, firstMealDate, lastMealDate } from "../../src/lib/mealPlanner";
import type { MenuPreview, MenuProposal } from "../../src/lib/menuShopping";
import { formatQuantity, shoppingCategories, shoppingLimits, shoppingUnits } from "../../src/lib/shopping";
import type { ShoppingDetails } from "../../src/lib/shopping";
import { consolidateShopping, normalizeIngredient } from "../../src/lib/shoppingConsolidation";

const button = "min-h-11 rounded-xl bg-violet-100 px-3 text-sm font-semibold text-violet-900 disabled:opacity-50";
const primary = "min-h-11 rounded-xl bg-violet-700 px-3 text-sm font-semibold text-white disabled:opacity-50";
const input = "block min-h-11 w-full min-w-0 rounded-lg bg-white p-2 text-sm";
type Choice = { selected: boolean; quantity: string; unit: ShoppingDetails["unit"]; category: ShoppingDetails["category"] };
const initial = (item: MenuProposal): Choice => ({
  selected: !item.invalid, quantity: item.quantity === null ? "" : String(item.quantity), unit: item.unit, category: item.category,
});
const messages: Record<string, string> = {
  "menu-changed": "Les menus ou recettes ont changé. Refaire l’aperçu avant de confirmer.",
  "menu-already-confirmed": "Cet aperçu a déjà été confirmé avec une autre sélection.",
  "shopping-limit": "La liste n’a pas assez de place. Aucun article n’a été ajouté.",
  "invalid-fields": "Vérifiez les confirmations, les quantités et les autres champs.",
  "consolidation-quantity": "Un total est hors limites ou ne peut pas être enregistré sans arrondi. Corrigez les quantités ou désactivez le regroupement.",
  "consolidation-size": "Ce regroupement contient trop de contributions. Réduisez la sélection.",
  forbidden: "Vous n’avez plus accès à ce groupe.",
  unauthenticated: "Reconnectez-vous pour continuer.",
};

export function MenuImport({ groupId, user, close, onAdded }: {
  groupId: string; user: Pick<User, "getIdToken">; close: () => void; onAdded: (added: number) => void;
}) {
  const [date, setDate] = useState(() => currentMealDate());
  const [preview, setPreview] = useState<MenuPreview>();
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [current, setCurrent] = useState<Record<string, boolean>>({});
  const [reference, setReference] = useState<Record<string, boolean>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [retryOnly, setRetryOnly] = useState(false);
  const [consolidate, setConsolidate] = useState(false);
  const pending = useRef(false);
  const retryCommand = useRef<object | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);

  const selection = preview?.origins.flatMap((origin) =>
    (origin.archived || origin.versionChanged) && !current[origin.id] ? [] :
      origin.ingredients.flatMap((item) => {
        if (item.needsReference && !reference[origin.id]) return [];
        const choice = choices[item.id] ?? initial(item);
        if (!choice.selected) return [];
        return [{ id: item.id, name: item.name, meal: origin.title, recipe: origin.recipeName, mealId: origin.id, quantity: choice.quantity ? Number(choice.quantity) : null,
          unit: choice.unit, category: choice.category, useCurrent: Boolean(current[origin.id]), useReference: Boolean(reference[origin.id]) }];
      })) ?? [];
  const groups = consolidateShopping(selection, consolidate);
  const invalidTotal = groups.some((group) => group.invalid);
  const blocked = !groups.length || invalidTotal || groups.length > (preview?.capacity ?? 0);
  const existing = new Map<string, NonNullable<MenuPreview["existing"]>>();
  for (const article of preview?.existing ?? []) {
    const key = normalizeIngredient(article.name);
    existing.set(key, [...(existing.get(key) ?? []), article]);
  }
  function change(item: MenuProposal, values: Partial<Choice>) {
    setChoices((previous) => ({ ...previous, [item.id]: { ...(previous[item.id] ?? initial(item)), ...values } }));
  }
  async function send(confirm: boolean) {
    if (pending.current) return;
    setError("");
    setBusy(true);
    pending.current = true;
    try {
      const body = confirm ? retryCommand.current ?? {
        action: "menu-confirm", date, requestId: preview?.requestId, fingerprint: preview?.fingerprint, consolidate,
        selection: selection.map(({ id, quantity, unit, category, useCurrent, useReference }) =>
          ({ id, quantity, unit, category, useCurrent, useReference })),
      } : { action: "menu-preview", date };
      if (confirm) retryCommand.current = body;
      const response = await fetch(`/api/groups/${encodeURIComponent(groupId)}/shopping`, {
        method: "POST", headers: { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (response.status >= 500) throw new Error("Le serveur ne répond pas.");
      const result = await response.json();
      retryCommand.current = null;
      setRetryOnly(false);
      if (!response.ok) {
        if (result.code === "menu-changed" || result.code === "shopping-limit" || result.code === "menu-already-confirmed") setPreview(undefined);
        setError(messages[result.code] ?? "Action indisponible.");
      } else if (confirm) onAdded(result.added);
      else { setPreview(result); setChoices({}); setCurrent({}); setReference({}); }
    } catch {
      setRetryOnly(Boolean(retryCommand.current));
      setError(confirm ? "Confirmation incertaine. Réessayez la même confirmation : les articles ne seront pas ajoutés deux fois."
        : "Aperçu indisponible. Réessayez.");
    } finally { pending.current = false; setBusy(false); }
  }

  return <dialog ref={dialog} aria-labelledby="menu-import-title" onCancel={(event) => {
    event.preventDefault(); if (!pending.current) close();
  }} className="fixed inset-x-0 bottom-0 m-0 max-h-[90dvh] w-full max-w-none overflow-auto rounded-t-3xl bg-white p-4 shadow-xl backdrop:bg-slate-900/35 sm:inset-0 sm:m-auto sm:max-w-2xl sm:rounded-3xl">
    <h2 id="menu-import-title" className="mb-2 text-lg font-semibold">Générer depuis les menus</h2>
    <form className="space-y-3 text-sm" onSubmit={(event) => {
      event.preventDefault();
      if (preview && !retryOnly && blocked) return;
      void send(Boolean(preview));
    }}>
      <fieldset disabled={busy || retryOnly} className="min-w-0 space-y-3">
        <label className="block">Date dans la semaine<input type="date" required min={firstMealDate} max={lastMealDate}
          value={date} className={`${input} bg-slate-100`} onChange={(event) => { setDate(event.target.value); setPreview(undefined); setError(""); }} /></label>
        {preview ? <>
          <div className="rounded-xl bg-violet-50 p-2" role="status">
            <p>Semaine du {preview.week.split("-").reverse().join("/")} : {preview.meals} repas, {preview.usable} avec des ingrédients,
              {" "}{preview.ignored} libres ou sans ingrédient, {preview.review} à vérifier.</p>
            <p>{selection.length} ingrédient(s) sélectionné(s) → {groups.length} article(s) · {preview.capacity} place(s) disponible(s)</p>
            {groups.length > preview.capacity ? <p className="text-rose-900">Réduisez la sélection pour respecter la capacité de la liste.</p> : null}
            {!preview.usable ? <p>Aucune recette exploitable pour cette semaine.</p> : null}
          </div>
          <label className="flex min-h-11 items-center gap-2 font-semibold">
            <input type="checkbox" className="size-5 shrink-0" checked={consolidate}
              onChange={(event) => setConsolidate(event.target.checked)} />
            Regrouper les ingrédients compatibles
          </label>
          {invalidTotal ? <p className="text-rose-900">{messages["consolidation-quantity"]}</p> : null}
          {consolidate && groups.some(({ members }) => members.length > 1) ? <section aria-label="Regroupements proposés" className="space-y-1">
            {groups.filter(({ members }) => members.length > 1).map(({ members, name, category, quantity, unit, invalid }) =>
              <details key={members[0].id} className="rounded-xl bg-violet-50 px-2">
                <summary className="min-h-11 cursor-pointer py-2 font-semibold wrap-anywhere">
                  {name} · {invalid ? "Total non enregistrable" : formatQuantity(quantity, unit)} · {members.length} contributions
                  <span className="block text-xs font-normal">{shoppingCategories[category][0]}</span>
                </summary>
                <ul className="space-y-1 pb-2 pl-2 text-xs">
                  {members.map((line) => <li key={line.id} className="wrap-anywhere">{formatQuantity(line.quantity, line.unit)} · {line.meal}
                    {" "}({line.recipe}) · {line.mealId.replace("_lunch", " Midi").replace("_dinner", " Soir")}</li>)}
                </ul>
              </details>)}
          </section> : null}
          {preview.origins.filter((origin) => origin.issue || origin.ingredients.length || origin.versionChanged || origin.archived).map((origin) => {
            const needsCurrent = origin.versionChanged || origin.archived;
            return <section key={origin.id} className="min-w-0 space-y-2 rounded-xl border border-violet-100 p-2">
              <h3 className="font-semibold wrap-anywhere">{origin.title}</h3>
              <p className="text-xs text-slate-600">{origin.id.replace("_lunch", " · Midi").replace("_dinner", " · Soir")}</p>
              {origin.issue ? <p className="text-rose-900">{origin.issue === "missing" ? "Fiche introuvable : repas exclu." : "Fiche invalide : repas exclu."}</p> : <>
                <p className="wrap-anywhere">Fiche actuelle : {origin.recipeName}</p>
                {needsCurrent ? <label className="flex min-h-11 items-center gap-2 text-amber-950">
                  <input type="checkbox" className="size-5 shrink-0" checked={Boolean(current[origin.id])}
                    onChange={(event) => setCurrent({ ...current, [origin.id]: event.target.checked })} />
                  {origin.archived ? "Fiche archivée. " : ""}{origin.versionChanged ? "Version différente de celle du repas. " : ""}Utiliser les ingrédients de la fiche actuelle.
                </label> : null}
                {origin.ingredients.some((item) => item.needsReference) ? <label className="flex min-h-11 items-center gap-2 text-amber-950">
                  <input type="checkbox" className="size-5 shrink-0" checked={Boolean(reference[origin.id])}
                    onChange={(event) => setReference({ ...reference, [origin.id]: event.target.checked })} />
                  Portions ou nombre de personnes manquants. Utiliser les quantités de référence.
                </label> : null}
                {origin.ingredients.map((item) => {
                  const choice = choices[item.id] ?? initial(item);
                  const allowed = (!needsCurrent || current[origin.id]) && (!item.needsReference || reference[origin.id]);
                  return <div key={item.id} className="min-w-0 space-y-1 rounded-xl bg-slate-50 p-2">
                    <label className="flex min-h-11 items-center gap-2 font-semibold wrap-anywhere">
                      <input type="checkbox" className="size-5 shrink-0" disabled={!allowed || (item.invalid && !choice.quantity)}
                        checked={Boolean(allowed && choice.selected)} onChange={(event) => change(item, { selected: event.target.checked })} />
                      {item.name}
                    </label>
                    {item.duplicate ? <details className="text-xs text-amber-950">
                      <summary className="min-h-11 cursor-pointer py-2">Déjà dans la liste (non modifié)</summary>
                      <ul className="space-y-1 px-2 pb-2">{(existing.get(normalizeIngredient(item.name)) ?? []).map((article, index) =>
                        <li key={index} className="wrap-anywhere">{article.name} · {formatQuantity(article.quantity, article.unit) || "Quantité non précisée"}
                          {" "}· {article.purchased ? "Acheté" : "À acheter"}</li>)}</ul>
                    </details> : null}
                    {item.invalid ? <p className="text-xs text-rose-900">Quantité calculée hors limites : corrigez-la avant de sélectionner.</p> : null}
                    <div className="grid gap-1.5 sm:grid-cols-3">
                      <label className="min-w-0">Quantité<input type="number" step="any" min={shoppingLimits.minQuantity} max={shoppingLimits.maxQuantity}
                        className={input} value={choice.quantity} disabled={!allowed} required={item.invalid && choice.selected}
                        onChange={(event) => change(item, { quantity: event.target.value,
                          ...(item.invalid && !event.target.value ? { selected: false } : {}) })} /></label>
                      <label className="min-w-0">Unité<select aria-label={`Unité : ${item.name}`} className={input} value={choice.unit ?? ""} disabled={!allowed}
                        onChange={(event) => change(item, { unit: (event.target.value || null) as ShoppingDetails["unit"] })}>
                        <option value="">Aucune</option>{Object.entries(shoppingUnits).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                      </select></label>
                      <label className="min-w-0">Catégorie<select aria-label={`Catégorie : ${item.name}`} className={input} value={choice.category} disabled={!allowed}
                        onChange={(event) => change(item, { category: event.target.value as ShoppingDetails["category"] })}>
                        {Object.entries(shoppingCategories).map(([id, [name]]) => <option key={id} value={id}>{name}</option>)}
                      </select></label>
                    </div>
                  </div>;
                })}
              </>}
            </section>;
          })}
        </> : null}
      </fieldset>
      {error ? <p role="alert" className="rounded-xl bg-rose-50 p-2 text-rose-950">{error}</p> : null}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={button} disabled={busy} onClick={close}>Fermer</button>
        {preview ? <button type="button" className={button} disabled={busy || retryOnly} onClick={() => void send(false)}>Refaire l’aperçu</button> : null}
        <button type="submit" className={primary} disabled={busy || Boolean(preview && blocked && !retryOnly)}>
          {busy ? "Chargement…" : retryOnly ? "Réessayer la confirmation" : preview ? "Confirmer l’ajout" : "Afficher l’aperçu"}
        </button>
      </div>
    </form>
  </dialog>;
}
