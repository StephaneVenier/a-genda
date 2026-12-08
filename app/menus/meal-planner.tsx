"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { User } from "firebase/auth";
import { PageHeader } from "../_components/page-header";
import { useMealWeek } from "../../src/hooks/useMealWeek";
import { currentMealDate, firstMealDate, isMealDate, lastMealDate, mealId, mealLimits, mealSlots, mealWeek, shiftMealWeek } from "../../src/lib/mealPlanner";
import type { Meal, MealSlot } from "../../src/lib/mealPlanner";
import { doc, getDocFromServer } from "firebase/firestore";
import { getFirebase } from "../../src/lib/firebase";
import { useRecipes } from "../../src/hooks/useRecipes";
import { recipeTypes, searchName } from "../../src/lib/recipes";
import type { Recipe } from "../../src/lib/recipes";
import { RecipeDetail, RecipeLibrary } from "./recipe-library";
import { CopyMealDialog } from "./copy-meal-dialog";
import type { CopySource } from "./copy-meal-dialog";

const button = "min-h-11 rounded-xl bg-violet-100 px-2.5 text-sm font-semibold text-violet-900 disabled:opacity-50";
const primary = "min-h-11 rounded-xl bg-violet-700 px-3 text-sm font-semibold text-white disabled:opacity-50";
const input = "block w-full min-w-0 rounded-xl bg-slate-100 p-2";
const period = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const weekday = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });
const label = (formatter: Intl.DateTimeFormat, date: string) => formatter.format(new Date(date + "T00:00Z"));
const slots = ["lunch", "dinner"] as const;
type Selection = { date: string; slot: MealSlot; meal?: Meal; revision: number };

export function MealPlanner({ groupId, groupName, user }: {
  groupId: string; groupName: string; user: Pick<User, "getIdToken">;
}) {
  const [current, setCurrent] = useState<string>();
  const [chosen, setChosen] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState<Selection>();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [conflict, setConflict] = useState(false);
  const [notice, setNotice] = useState("");
  const [library, setLibrary] = useState(false);
  const [recipeAttempt, setRecipeAttempt] = useState(0);
  const [recipeId, setRecipeId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [recipeSearch, setRecipeSearch] = useState("");
  const [copySource, setCopySource] = useState<CopySource>();
  const [historicalDetail, setHistoricalDetail] = useState<{ key: number; recipe?: Recipe }>();
  const catalogue = useRecipes(groupId, recipeAttempt);
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef(false);
  const formRevision = useRef(0);
  useEffect(() => {
    const initial = window.setTimeout(() => setCurrent(currentMealDate()), 0);
    const timer = window.setInterval(() => setCurrent(currentMealDate()), 30000);
    return () => { window.clearTimeout(initial); window.clearInterval(timer); };
  }, []);
  const date = chosen ?? current;
  const week = date ? mealWeek(date) : undefined;
  const result = useMealWeek(week ? groupId : "", week?.start ?? "", week?.end ?? "", attempt);
  const meals = new Map(result?.meals.map((item) => [item.id, item]));
  const unavailable = !result || Boolean(result.error);

  function navigate(next: string | undefined) {
    const target = next ?? current;
    if (target && mealWeek(target).start !== week?.start) setAttempt((value) => value + 1);
    setChosen(next);
    setNotice("");
  }
  function open(day: string, slot: MealSlot) {
    const meal = meals.get(mealId(day, slot));
    setSelected({ date: day, slot, meal, revision: ++formRevision.current });
    setRecipeId(meal?.recipe?.id ?? null);
    setRecipeSearch("");
    setTitle(meal?.title ?? "");
    setHistoricalDetail(undefined);
    setFailure("");
    setConflict(false);
    setConfirm(false);
    dialog.current?.showModal();
  }
  async function showHistorical(revision: number, id: string) {
    const firebase = getFirebase();
    const snapshot = firebase ? await getDocFromServer(doc(firebase.db, "groups", groupId, "recipes", id)).catch(() => null) : null;
    if (formRevision.current === revision) setHistoricalDetail({ key: revision,
      recipe: snapshot?.exists() ? { ...snapshot.data(), id: snapshot.id } as Recipe : undefined });
  }
  async function save(action: "create" | "update" | "delete", form?: FormData) {
    if (!selected || pending.current || unavailable) return;
    const { date, slot, meal } = selected;
    pending.current = true;
    setBusy(true);
    setFailure("");
    try {
      const rawServings = form?.get("servings");
      const response = await fetch(`/api/groups/${encodeURIComponent(groupId)}/meals`, {
        method: "POST",
        headers: { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": "application/json" },
        body: JSON.stringify({ action, id: mealId(date, slot), date, slot, ...(meal ? { revision: meal.revision } : {}),
          ...(form ? { title, recipeId, notes: form.get("notes"), servings: rawServings ? Number(rawServings) : null } : {}) }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        const code = body?.code;
        if (response.status === 409) setConflict(true);
        throw new Error(code === "slot-occupied" ? "Ce créneau vient d’être rempli. Fermez la fenêtre puis rouvrez le repas."
          : code === "meal-changed" ? "Ce repas a changé sur un autre appareil. Fermez la fenêtre puis rouvrez le créneau."
          : code === "invalid-recipe" ? "Cette fiche n’est plus disponible pour un nouveau repas."
          : code === "recipe-name-changed" ? "Le nom de la fiche a changé. Sélectionnez-la à nouveau."
          : code === "invalid-fields" ? "Vérifiez l’intitulé, les notes et le nombre de personnes."
          : code === "forbidden" ? "Vous n’avez plus accès à cette action."
          : code === "unauthenticated" ? "Reconnectez-vous pour continuer." : "Enregistrement impossible. Réessayez.");
      }
      setNotice(action === "delete" ? "Repas supprimé." : "Repas enregistré.");
      dialog.current?.close();
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "Action indisponible.");
    } finally { pending.current = false; setBusy(false); }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!confirm && !conflict) void save(selected?.meal ? "update" : "create", new FormData(event.currentTarget));
  }

  return <main className="mx-auto max-w-7xl min-w-0 space-y-3 p-3 sm:p-6">
    <PageHeader title={library ? "Bibliothèque de plats et recettes" : "Menus de la semaine"} subtitle={groupName}
      action={<button type="button" className={button} onClick={() => setLibrary(!library)}>{library ? "Retour au planning" : "Bibliothèque"}</button>} />
    {library ? <RecipeLibrary groupId={groupId} user={user} catalogue={catalogue} retry={() => setRecipeAttempt((value) => value + 1)} />
    : week && date ? <>
      <section aria-label="Navigation des semaines" className="glass-card space-y-2 p-3">
        <h2 className="text-sm font-semibold sm:text-base" aria-live="polite">
          {label(period, week.start)} au {label(period, week.days[6])}
        </h2>
        <div className="flex flex-wrap items-end gap-1.5">
          <button type="button" className={button} aria-label="Semaine précédente" disabled={!isMealDate(shiftMealWeek(date, -1))} onClick={() => navigate(shiftMealWeek(date, -1))}>‹</button>
          <button type="button" className={button} onClick={() => navigate(undefined)}>Cette semaine</button>
          <button type="button" className={button} aria-label="Semaine suivante" disabled={!isMealDate(shiftMealWeek(date, 1))} onClick={() => navigate(shiftMealWeek(date, 1))}>›</button>
          <button type="button" className={button} disabled={unavailable} onClick={() => {
            setNotice(""); setCopySource({ kind: "week", from: week.start });
          }}>Dupliquer la semaine</button>
          <label className="min-w-0 text-xs font-medium">Choisir une date
            <input type="date" min={firstMealDate} max={lastMealDate} className={`${input} min-h-11 text-sm`} value={date}
              onChange={(event) => { if (isMealDate(event.target.value)) navigate(event.target.value); }} />
          </label>
        </div>
      </section>
      {notice ? <p role="status" className="rounded-xl bg-emerald-50 p-2 text-sm">{notice}</p> : null}
      {!result ? <p role="status" className="text-sm">Chargement des repas…</p> : result.error ?
        <p role="alert" className="rounded-xl bg-rose-50 p-2 text-sm text-rose-900">{result.error}{" "}
          <button type="button" className={button} onClick={() => setAttempt((value) => value + 1)}>Réessayer</button>
        </p> : !result.meals.length ? <p className="text-sm text-slate-600">Aucun repas prévu cette semaine.</p> : null}
      <div className="grid min-w-0 gap-1.5 md:grid-cols-2 2xl:grid-cols-3">
        {week.days.map((day) => <section key={day} aria-label={label(weekday, day)}
          className={`glass-card min-w-0 rounded-2xl p-2 ${day === current ? "ring-2 ring-violet-400" : ""}`}>
          <h3 className="mb-1 flex flex-wrap items-center gap-1.5 text-sm font-semibold capitalize" aria-current={day === current ? "date" : undefined}>
            {label(weekday, day)}{day === current ? <span className="rounded-full bg-violet-100 px-2 text-xs normal-case text-violet-900">Aujourd’hui</span> : null}
          </h3>
          <div className="grid grid-cols-2 gap-1.5">{slots.map((slot) => {
            const meal = meals.get(mealId(day, slot));
            const title = meal?.title ?? (unavailable || !isMealDate(day) ? "—" : "+ Ajouter");
            return <button key={slot} type="button" disabled={unavailable || !isMealDate(day)} onClick={() => open(day, slot)}
              aria-label={`${label(weekday, day)}, ${mealSlots[slot]} : ${title}`}
              className={`min-h-12 min-w-0 rounded-xl p-2 text-left text-sm transition hover:brightness-95 disabled:opacity-60 ${slot === "lunch" ? "bg-amber-50 text-amber-950" : "bg-violet-50 text-violet-950"}`}>
              <span className="block text-xs font-semibold">{mealSlots[slot]}</span>
              <span className="block wrap-anywhere">{title}</span>
            </button>;
          })}</div>
        </section>)}
      </div>
    </> : <p role="status">Chargement de la semaine…</p>}
    <dialog ref={dialog} aria-labelledby="meal-title" onCancel={(event) => { if (pending.current) event.preventDefault(); }}
      className="fixed inset-x-0 bottom-0 m-0 max-h-[90dvh] w-full max-w-none overflow-auto rounded-t-3xl bg-white p-4 shadow-xl backdrop:bg-slate-900/35 sm:inset-0 sm:m-auto sm:max-w-md sm:rounded-3xl">
      <h2 id="meal-title" className="text-lg font-semibold">{selected?.meal ? "Modifier le repas" : "Ajouter un repas"}</h2>
      {selected ? <form key={selected.revision} className="mt-2 space-y-2 text-sm" onSubmit={submit}>
        <p className="text-slate-600">{label(weekday, selected.date)} · {mealSlots[selected.slot]}</p>
        {selected.meal && !confirm ? <button type="button" className={button} disabled={busy || unavailable} onClick={() => {
          dialog.current?.close(); setNotice(""); setCopySource({ kind: "meal", from: { date: selected.date, slot: selected.slot } });
        }}>Copier ce repas</button> : null}
        {catalogue?.items.some((item) => !item.archived) ? <label className="block">Rechercher un plat<input
          type="search" className={input} value={recipeSearch} onChange={(event) => setRecipeSearch(event.target.value)} />
        </label> : null}
        <label className="block min-w-0">Plat ou recette<select className={input} value={recipeId ?? ""} onChange={(event) => {
          const id = event.target.value;
          const item = catalogue?.items.find((recipe) => recipe.id === id && !recipe.archived);
          const historical = selected.meal?.recipe;
          setRecipeId(id || null);
          if (historical && id === historical.id) setTitle(historical.name);
          else if (item) setTitle(item.name);
        }}>
          <option value="">Saisie libre</option>
          {selected.meal?.recipe ? <option value={selected.meal.recipe.id}>{selected.meal.recipe.name} (fiche liée)</option> : null}
          {catalogue?.items.filter((item) => !item.archived && item.id !== selected.meal?.recipe?.id &&
            (item.id === recipeId || searchName(item.name).includes(searchName(recipeSearch))))
            .map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          {recipeId && recipeId !== selected.meal?.recipe?.id && !catalogue?.items.some((item) => !item.archived && item.id === recipeId)
            ? <option value={recipeId}>Fiche devenue indisponible</option> : null}
        </select></label>
        {catalogue?.incomplete ? <p className="text-xs text-amber-900">Catalogue partiel : seules les premières fiches sont proposées.</p>
          : !catalogue || catalogue.error ? <p className="text-xs text-slate-600">{!catalogue ? "Chargement de la bibliothèque…" : "Bibliothèque indisponible. La saisie libre reste possible."}</p> : null}
        {selected.meal?.recipe ? <details className="rounded-xl bg-violet-50 p-2" onToggle={(event) => {
          if (event.currentTarget.open && historicalDetail?.key !== selected.revision && selected.meal?.recipe) {
            void showHistorical(selected.revision, selected.meal.recipe.id);
          }
        }}>
          <summary className="cursor-pointer">Consulter la fiche liée</summary>
          <div className="mt-2 space-y-1">
            <p className="wrap-anywhere">{selected.meal.recipe.name} · {recipeTypes[selected.meal.recipe.kind]} (au moment de la liaison)</p>
            {historicalDetail?.key !== selected.revision ? <p role="status">Chargement…</p>
              : historicalDetail.recipe ? <><p className="font-semibold wrap-anywhere">Fiche actuelle : {historicalDetail.recipe.name}</p>
                <RecipeDetail recipe={historicalDetail.recipe} /></> : <p>La fiche actuelle est indisponible.</p>}
          </div>
        </details> : null}
        <label className="block">Intitulé<input name="title" className={input} required maxLength={mealLimits.title} value={title}
          onChange={(event) => { setTitle(event.target.value); setRecipeId(null); }} /></label>
        {recipeId ? <p className="text-xs text-slate-600">Modifier l’intitulé retire le lien avec la fiche.</p> : null}
        <label className="block">Nombre de personnes (facultatif)<input name="servings" type="number" min={1} max={mealLimits.servings} step={1} className={input} defaultValue={selected.meal?.servings ?? ""} /></label>
        <label className="block">Notes (facultatif)<textarea name="notes" rows={2} maxLength={mealLimits.notes} className={input} defaultValue={selected.meal?.notes} /></label>
        {failure ? <p role="alert" className="rounded-xl bg-rose-50 p-2 text-rose-900">{failure}</p> : null}
        {result?.error ? <p role="alert" className="text-rose-900">{result.error}</p> : null}
        {confirm ? <p role="alert" className="wrap-anywhere text-rose-900">Supprimer « {selected.meal?.title} » ?</p> : null}
        <div className="flex flex-wrap justify-end gap-1.5">
          <button type="button" disabled={busy} className={button} onClick={() => { if (confirm && !conflict) setConfirm(false); else dialog.current?.close(); }}>
            {conflict ? "Fermer" : "Annuler"}
          </button>
          {selected.meal ? <button type="button" disabled={busy || conflict || unavailable} className="min-h-11 rounded-xl bg-rose-100 px-3 text-rose-900 disabled:opacity-50"
            onClick={() => confirm ? void save("delete") : setConfirm(true)}>{confirm ? "Confirmer la suppression" : "Supprimer"}</button> : null}
          {!confirm && !conflict ? <button type="submit" className={primary} disabled={busy || unavailable}>{busy ? "Enregistrement…" : "Enregistrer"}</button> : null}
        </div>
      </form> : null}
    </dialog>
    {copySource ? <CopyMealDialog source={copySource} groupId={groupId} user={user} close={() => setCopySource(undefined)}
      complete={({ copied, skipped }) => {
        setCopySource(undefined);
        setNotice(`${copied} repas copié${copied === 1 ? "" : "s"}.${skipped ? ` ${skipped} créneau(x) occupé(s) conservé(s).` : ""}`);
      }} /> : null}
  </main>;
}
