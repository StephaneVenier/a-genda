"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { categoryPalette } from "../../src/lib/calendarCategories";
import type { CustomCategory } from "../../src/lib/calendarCategories";
import { emptyFilters } from "../../src/lib/calendarFilters";
import type { Filters } from "../../src/lib/calendarFilters";

const button = "min-h-10 rounded-xl bg-violet-100 px-3 text-sm font-semibold text-violet-900 disabled:opacity-50";
const field = "block w-full min-w-0 rounded-xl bg-slate-100 p-2";
export type Option = { id: string; label: string };
const toggle = (list: string[], id: string) => list.includes(id) ? list.filter((value) => value !== id) : [...list, id];

export function FilterPanel({ value, change, categories, people }: {
  value: Filters; change: (value: Filters) => void; categories: Option[]; people: Option[];
}) {
  const chips = (options: Option[], selected: string[], update: (id: string) => void) =>
    <div className="flex flex-wrap gap-1.5">{options.map(({ id, label }) => <button key={id} type="button"
      aria-pressed={selected.includes(id)} className="min-h-10 max-w-full break-words rounded-xl bg-slate-100 px-2 text-sm aria-pressed:bg-violet-700 aria-pressed:text-white"
      onClick={() => update(id)}>{label}</button>)}</div>;
  return <div id="agenda-filters" className="min-w-0 space-y-3 rounded-xl border border-violet-100 p-3">
    <fieldset className="min-w-0 space-y-1">
      <legend className="text-sm font-semibold">Catégories</legend>
      {chips([{ id: "", label: "Tout afficher" }, ...categories], value.categories.length ? value.categories : [""],
        (id) => change({ ...value, categories: id ? toggle(value.categories, id) : [] }))}
    </fieldset>
    <label className="block text-sm font-semibold">Personnes<select className={field} value={value.mode}
      onChange={(event) => change({ ...value, mode: event.target.value as Filters["mode"] })}>
      <option value="all">Tous les événements</option><option value="mine">Mes événements</option>
      <option value="people">Personnes sélectionnées</option>
    </select></label>
    {value.mode === "people" ? <>
      {chips(people, value.people, (id) => change({ ...value, people: toggle(value.people, id) }))}
      <p className="text-xs text-slate-600">Les événements collectifs restent visibles.</p>
    </> : null}
    <button type="button" className={button} onClick={() => change(emptyFilters)}>Réinitialiser les filtres</button>
  </div>;
}

export function CategoryPanel({ items, unavailable, save }: {
  items: CustomCategory[]; unavailable: boolean;
  save: (id: string | undefined, values: Omit<CustomCategory, "id">) => Promise<void>;
}) {
  const [selected, setSelected] = useState<CustomCategory>();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ error: boolean; message: string }>();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setFeedback(undefined);
    const archived = form.get("archived") === "on";
    try {
      await save(selected?.id, { name: String(form.get("name")), color: form.get("color") as CustomCategory["color"], archived });
      setSelected(undefined);
      setFeedback({ error: false, message: "Catégorie enregistrée." });
      if (event.target instanceof HTMLFormElement) event.target.reset();
    } catch (error) {
      setFeedback({ error: true, message: error instanceof Error ? error.message : "Action indisponible." });
    } finally { setBusy(false); }
  }
  return <section id="agenda-categories" aria-label="Configuration des catégories" className="min-w-0 space-y-3 rounded-xl border border-violet-100 p-3">
    <p className="text-sm text-slate-600">Les catégories natives sont fixes. Les changements ne modifient pas les événements existants.</p>
    {items.length ? <ul className="flex flex-wrap gap-1.5">{items.map((item) => <li key={item.id} className="min-w-0 max-w-full">
      <button type="button" className={`min-h-10 max-w-full break-words rounded-xl px-2 text-sm ${categoryPalette[item.color][1]}`}
        aria-pressed={selected?.id === item.id} disabled={busy} onClick={() => setSelected(item)}>
        {item.name}{item.archived ? " (archivée)" : ""}
      </button>
    </li>)}</ul> : null}
    <form key={selected?.id ?? "new"} className="grid gap-2 text-sm sm:grid-cols-2" onSubmit={submit}>
      <label className="min-w-0">Nom de la catégorie<input className={field} name="name" required maxLength={40} defaultValue={selected?.name} /></label>
      <label className="min-w-0">Couleur<select className={field} name="color" defaultValue={selected?.color ?? "violet"}>
        {Object.entries(categoryPalette).map(([id, [label]]) => <option key={id} value={id}>{label}</option>)}
      </select></label>
      {selected ? <label className="flex min-h-10 items-center gap-2"><input name="archived" type="checkbox" defaultChecked={selected.archived} /> Archivée</label> : null}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button type="submit" className={button} disabled={busy || unavailable}>{selected ? "Enregistrer la catégorie" : "Créer une catégorie"}</button>
        {selected ? <button type="button" className={button} disabled={busy} onClick={() => setSelected(undefined)}>Annuler</button> : null}
      </div>
    </form>
    {feedback ? <p role={feedback.error ? "alert" : "status"} className="text-sm">{feedback.message}</p> : null}
  </section>;
}
