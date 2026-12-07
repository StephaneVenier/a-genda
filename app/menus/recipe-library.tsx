"use client";

import { useRef, useState } from "react";
import type { FormEvent } from "react";
import type { User } from "firebase/auth";
import { ingredientUnits, recipeCategories, recipeLimits, recipeTypes, searchName } from "../../src/lib/recipes";
import type { Recipe, RecipeInput } from "../../src/lib/recipes";

const button = "min-h-11 rounded-xl bg-violet-100 px-2.5 text-sm font-semibold text-violet-900 disabled:opacity-50";
const primary = "min-h-11 rounded-xl bg-violet-700 px-3 text-sm font-semibold text-white disabled:opacity-50";
const field = "block w-full min-w-0 rounded-xl bg-slate-100 p-2";
const dialogClass = "fixed inset-x-0 bottom-0 m-0 max-h-[90dvh] w-full max-w-none overflow-auto rounded-t-3xl bg-white p-4 shadow-xl backdrop:bg-slate-900/35 sm:inset-0 sm:m-auto sm:max-w-xl sm:rounded-3xl";

export function RecipeDetail({ recipe }: { recipe: Recipe }) {
  return <div className="space-y-2 text-sm wrap-anywhere">
    <p>{recipeTypes[recipe.kind]}{recipe.category ? " · " + recipeCategories[recipe.category] : ""}{recipe.archived ? " · Archivée" : ""}</p>
    {recipe.description ? <p className="whitespace-pre-wrap">{recipe.description}</p> : null}
    <dl className="flex flex-wrap gap-3 text-slate-700">
      {recipe.portions !== null ? <div><dt>Portions de référence</dt><dd className="font-semibold">{recipe.portions}</dd></div> : null}
      {recipe.prepMinutes !== null ? <div><dt>Préparation</dt><dd className="font-semibold">{recipe.prepMinutes} min</dd></div> : null}
      {recipe.cookMinutes !== null ? <div><dt>Cuisson</dt><dd className="font-semibold">{recipe.cookMinutes} min</dd></div> : null}
    </dl>
    {recipe.ingredients.length ? <section><h3 className="font-semibold">Ingrédients</h3>
      <ol className="list-decimal space-y-1 pl-5">{recipe.ingredients.map((item, index) => <li key={index}>
        {[item.quantity?.toLocaleString("fr-FR", { maximumFractionDigits: 20 }), item.unit && ingredientUnits[item.unit], item.name].filter(Boolean).join(" ")}
      </li>)}</ol>
    </section> : null}
    {recipe.instructions ? <section><h3 className="font-semibold">Instructions</h3><p className="whitespace-pre-wrap">{recipe.instructions}</p></section> : null}
    {recipe.notes ? <section><h3 className="font-semibold">Notes</h3><p className="whitespace-pre-wrap">{recipe.notes}</p></section> : null}
  </div>;
}

function RecipeEditor({ recipe, save, busy }: { recipe: Recipe | undefined; save: (recipe: RecipeInput) => void; busy: boolean }) {
  const [kind, setKind] = useState(recipe?.kind ?? "dish");
  const [rows, setRows] = useState(() => (recipe?.ingredients ?? []).map((item, index) => ({ key: index, item })));
  const next = useRef(rows.length);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const str = (key: string) => String(values.get(key) ?? "");
    const num = (key: string) => str(key) ? Number(str(key)) : null;
    save({ name: str("name"), kind, description: str("description"), category: (str("category") || null) as RecipeInput["category"],
      portions: num("portions"), prepMinutes: num("prep"), cookMinutes: num("cook"), notes: str("notes"),
      instructions: kind === "recipe" ? str("instructions") : "",
      ingredients: kind === "recipe" ? rows.map(({ key }) => ({
        name: str("name-" + key), quantity: num("qty-" + key), unit: (str("unit-" + key) || null) as RecipeInput["ingredients"][number]["unit"],
      })) : [] });
  }
  return <form id="recipe-editor" className="space-y-2 text-sm" onSubmit={submit}>
    <label className="block">Nom<input name="name" className={field} required maxLength={recipeLimits.name} defaultValue={recipe?.name} /></label>
    <div className="grid gap-2 sm:grid-cols-2">
      <label className="min-w-0">Type<select name="kind" className={field} value={kind} onChange={(event) => setKind(event.target.value as Recipe["kind"])}>
        {Object.entries(recipeTypes).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <label className="min-w-0">Catégorie<select name="category" className={field} defaultValue={recipe?.category ?? ""}>
        <option value="">Aucune</option>{Object.entries(recipeCategories).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
    </div>
    <label className="block">Description<textarea name="description" rows={2} className={field} maxLength={recipeLimits.description} defaultValue={recipe?.description} /></label>
    <div className="grid grid-cols-3 gap-1.5">
      {([["portions", "Portions", recipe?.portions, 1, recipeLimits.portions],
        ["prep", "Prépa. (min)", recipe?.prepMinutes, 0, recipeLimits.minutes],
        ["cook", "Cuisson (min)", recipe?.cookMinutes, 0, recipeLimits.minutes]] as const).map(([name, label, value, min, max]) =>
        <label key={name} className="min-w-0 text-xs sm:text-sm">{label}<input className={field} name={name} type="number" min={min} max={max} defaultValue={value ?? ""} /></label>)}
    </div>
    <fieldset hidden={kind !== "recipe"} disabled={kind !== "recipe" || busy} className="min-w-0 space-y-2 rounded-xl bg-violet-50 p-2">
      <legend className="font-semibold">Ingrédients (facultatifs)</legend>
      {rows.map(({ key, item }, index) => <fieldset key={key} className="min-w-0 space-y-1.5 rounded-xl bg-white p-2">
        <legend className="text-xs font-semibold">Ingrédient {index + 1}</legend>
        <label className="block">Nom de l’ingrédient<input name={"name-" + key} className={field} required maxLength={recipeLimits.ingredientName} defaultValue={item?.name} /></label>
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-1.5">
          <label className="min-w-0">Quantité<input name={"qty-" + key} className={field} type="number" step="any" min={0.001} max={recipeLimits.quantity} defaultValue={item?.quantity ?? ""} /></label>
          <label className="min-w-0">Unité<select name={"unit-" + key} className={field} defaultValue={item?.unit ?? ""}>
            <option value="">Aucune</option>{Object.entries(ingredientUnits).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select></label>
        </div>
        <button type="button" className={button} onClick={() => setRows(rows.filter((row) => row.key !== key))}>Retirer l’ingrédient {index + 1}</button>
      </fieldset>)}
      <button type="button" className={button} disabled={rows.length >= recipeLimits.ingredients} onClick={() => {
        setRows([...rows, { key: next.current++, item: { name: "", quantity: null, unit: null } }]);
      }}>+ Ajouter un ingrédient</button>
    </fieldset>
    <label hidden={kind !== "recipe"} className="block" style={kind === "recipe" ? undefined : { display: "none" }}>Instructions<textarea
      name="instructions" rows={3} className={field} maxLength={recipeLimits.instructions} defaultValue={recipe?.instructions} /></label>
    <label className="block">Notes<textarea name="notes" rows={2} className={field} maxLength={recipeLimits.notes} defaultValue={recipe?.notes} /></label>
  </form>;
}

export function RecipeLibrary({ groupId, user, catalogue, retry }: {
  groupId: string; user: Pick<User, "getIdToken">;
  catalogue?: { items: Recipe[]; error: boolean; incomplete: boolean }; retry: () => void;
}) {
  const [search, setSearch] = useState("");
  const [archived, setArchived] = useState(false);
  const [selected, setSelected] = useState<Recipe>();
  const [editing, setEditing] = useState(false);
  const [serial, setSerial] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [notice, setNotice] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef(false);
  const matches = catalogue?.items.filter((item) => item.archived === archived && searchName(item.name).includes(searchName(search)));
  function open(recipe?: Recipe) {
    setSelected(recipe);
    setEditing(!recipe);
    setFailure("");
    setNotice("");
    setSerial((value) => value + 1);
    dialog.current?.showModal();
  }
  async function save(recipe?: RecipeInput) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setFailure("");
    try {
      const meta = selected ? { id: selected.id, revision: selected.revision } : {};
      const response = await fetch(`/api/groups/${encodeURIComponent(groupId)}/recipes`, {
        method: "POST",
        headers: { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": "application/json" },
        body: JSON.stringify(recipe ? { ...meta, action: selected ? "update" : "create", recipe }
          : { ...meta, action: "archive", archived: !selected?.archived }),
      });
      if (!response.ok) {
        const code = (await response.json().catch(() => null))?.code;
        throw new Error(code === "recipe-changed" ? "Cette fiche a changé. Fermez la fenêtre puis rouvrez-la."
          : code === "invalid-fields" ? "Vérifiez les champs de la fiche."
          : code === "forbidden" ? "Vous n’avez plus accès à cette action."
          : code === "unauthenticated" ? "Reconnectez-vous pour continuer." : "Enregistrement impossible.");
      }
      setNotice(recipe ? "Fiche enregistrée." : selected?.archived ? "Fiche restaurée." : "Fiche archivée.");
      dialog.current?.close();
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "Action indisponible.");
    } finally { pending.current = false; setBusy(false); }
  }
  return <section aria-label="Bibliothèque" className="glass-card min-w-0 space-y-2 p-3">
    <div className="flex flex-wrap items-end gap-2">
      <label className="min-w-0 flex-1 text-sm">Rechercher par nom<input type="search" className={field} value={search}
        onChange={(event) => setSearch(event.target.value)} /></label>
      <button type="button" className={primary} onClick={() => open()}>+ Nouvelle fiche</button>
    </div>
    <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={archived}
      onChange={(event) => setArchived(event.target.checked)} /> Fiches archivées</label>
    {notice ? <p role="status" className="text-sm text-emerald-900">{notice}</p> : null}
    {!catalogue ? <p role="status">Chargement des fiches…</p> : catalogue.error ? <p role="alert">
      Bibliothèque indisponible. <button type="button" className={button} onClick={retry}>Réessayer</button>
    </p> : null}
    {catalogue?.incomplete ? <p role="status" className="rounded-xl bg-amber-50 p-2 text-sm">Catalogue partiel : recherche limitée aux {recipeLimits.catalogue} premières fiches.</p> : null}
    {matches?.length ? <ul className="grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3">{matches.map((item) => <li key={item.id} className="min-w-0">
      <button type="button" className="min-h-11 w-full rounded-xl bg-violet-50 p-2 text-left text-sm wrap-anywhere" onClick={() => open(item)}>
        <strong className="block">{item.name}</strong><span className="text-xs text-slate-600">{recipeTypes[item.kind]}</span>
      </button>
    </li>)}</ul> : catalogue && !catalogue.error ? <p className="text-sm text-slate-600">Aucune fiche correspondante dans les résultats chargés.</p> : null}
    <dialog ref={dialog} aria-labelledby="recipe-heading" className={dialogClass} onCancel={(event) => { if (pending.current) event.preventDefault(); }}>
      <h2 id="recipe-heading" className="mb-2 text-lg font-semibold wrap-anywhere">{editing ? selected ? "Modifier la fiche" : "Nouvelle fiche" : selected?.name}</h2>
      {editing ? <RecipeEditor key={serial} recipe={selected} busy={busy} save={(value) => void save(value)} />
        : selected ? <RecipeDetail recipe={selected} /> : null}
      {failure ? <p role="alert" className="mt-2 text-sm text-rose-900">{failure}</p> : null}
      <div className="mt-3 flex flex-wrap justify-end gap-1.5">
        <button type="button" className={button} disabled={busy} onClick={() => dialog.current?.close()}>{editing ? "Annuler" : "Fermer"}</button>
        {editing ? <button type="submit" form="recipe-editor" className={primary} disabled={busy}>Enregistrer</button> : selected ? <>
          <button type="button" className={button} disabled={busy} onClick={() => void save()}>{selected.archived ? "Restaurer" : "Archiver"}</button>
          <button type="button" className={primary} disabled={busy} onClick={() => setEditing(true)}>Modifier</button>
        </> : null}
      </div>
    </dialog>
  </section>;
}
