"use client";

import { useEffect, useRef, useState } from "react";
import type { User } from "firebase/auth";
import { copyPairs } from "../../src/lib/mealCopy";
import type { MealCopyPreview, MealCopyTarget, MealPosition } from "../../src/lib/mealCopy";
import { firstMealDate, lastMealDate, mealSlots, mealWeek, shiftMealWeek } from "../../src/lib/mealPlanner";
import type { MealSlot } from "../../src/lib/mealPlanner";

export type CopySource = { kind: "meal"; from: MealPosition } | { kind: "week"; from: string };
const button = "min-h-11 rounded-xl bg-violet-100 px-3 text-sm font-semibold text-violet-900 disabled:opacity-50";
const field = "block w-full min-w-0 rounded-xl bg-slate-100 p-2";
const formatter = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const display = (date: string) => formatter.format(new Date(date + "T00:00Z"));
const weekLabel = (date: string) => { const { days } = mealWeek(date); return display(days[0]) + " au " + display(days[6]); };
const messages: Record<string, string> = {
  "copy-changed": "Les repas ou les créneaux ont changé sur un autre appareil. Affichez un nouvel aperçu.",
  "same-destination": "La destination doit être différente de la source.",
  "invalid-fields": "Vérifiez la date et le créneau de destination.",
  "source-invalid": "Un repas source contient des données incohérentes. Aucune copie n’a été effectuée.",
  "slot-occupied": "Le créneau de destination est déjà occupé.",
  forbidden: "Vous n’avez plus accès à ce groupe.",
  unauthenticated: "Reconnectez-vous pour continuer.",
};

export function CopyMealDialog({ source, groupId, user, close, complete }: {
  source: CopySource; groupId: string; user: Pick<User, "getIdToken">;
  close: () => void; complete: (result: { copied: number; skipped: number }) => void;
}) {
  const [date, setDate] = useState(() => shiftMealWeek(typeof source.from === "string" ? source.from : source.from.date, 1));
  const [slot, setSlot] = useState<MealSlot>(source.kind === "meal" ? source.from.slot : "lunch");
  const [preview, setPreview] = useState<MealCopyPreview>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const element = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = element.current;
    dialog?.showModal();
    return () => { dialog?.close(); };
  }, []);
  function reset() { setPreview(undefined); setError(""); }
  async function send(action: "preview" | "copy") {
    if (pending.current) return;
    const target: MealCopyTarget = source.kind === "meal" ? { ...source, to: { date, slot } } : { ...source, to: date };
    setError("");
    try { copyPairs(target); } catch (error) {
      setError(messages[error instanceof Error ? error.message : "invalid-fields"] ?? messages["invalid-fields"]);
      return;
    }
    pending.current = true;
    setBusy(true);
    try {
      const response = await fetch(`/api/groups/${encodeURIComponent(groupId)}/meals`, {
        method: "POST",
        headers: { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": "application/json" },
        body: JSON.stringify({ action, target, ...(action === "copy" ? { fingerprint: preview?.fingerprint } : {}) }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        if (action === "copy") setPreview(undefined);
        throw new Error(messages[body?.code] ?? "La copie est indisponible. Réessayez.");
      }
      if (action === "preview") setPreview(body as MealCopyPreview);
      else complete(body as { copied: number; skipped: number });
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Copie indisponible."); }
    finally { pending.current = false; setBusy(false); }
  }
  return <dialog ref={element} aria-labelledby="meal-copy-heading" onCancel={(event) => {
    event.preventDefault(); if (!pending.current) close();
  }} className="fixed inset-x-0 bottom-0 m-0 max-h-[90dvh] w-full max-w-none overflow-auto rounded-t-3xl bg-white p-4 shadow-xl backdrop:bg-slate-900/35 sm:inset-0 sm:m-auto sm:max-w-md sm:rounded-3xl">
    <h2 id="meal-copy-heading" className="text-lg font-semibold">{source.kind === "meal" ? "Copier ce repas" : "Dupliquer la semaine"}</h2>
    <form className="mt-2 space-y-3 text-sm" onSubmit={(event) => {
      event.preventDefault();
      if (!preview || preview.available) void send(preview ? "copy" : "preview");
    }}>
      <p className="text-slate-600">Source : {source.kind === "meal" ? display(source.from.date) + " · " + mealSlots[source.from.slot] : weekLabel(source.from)}</p>
      <label className="block min-w-0">{source.kind === "meal" ? "Date de destination" : "Date dans la semaine de destination"}
        <input type="date" required min={firstMealDate} max={lastMealDate} disabled={busy} className={field} value={date} onChange={(event) => {
          setDate(event.target.value); reset();
        }} />
      </label>
      {source.kind === "meal" ? <label className="block">Créneau de destination
        <select value={slot} className={field} disabled={busy} onChange={(event) => { setSlot(event.target.value as MealSlot); reset(); }}>
          <option value="lunch">Midi</option><option value="dinner">Soir</option>
        </select>
      </label> : null}
      {preview ? <div className="space-y-2 rounded-xl bg-violet-50 p-2" aria-live="polite">
        {preview.meal ? <div className="wrap-anywhere">
          <p className="font-semibold">{preview.meal.title}</p>
          {preview.meal.servings !== null ? <p>{preview.meal.servings} personne(s)</p> : null}
          {preview.meal.notes ? <p className="whitespace-pre-wrap">{preview.meal.notes}</p> : null}
          {preview.meal.recipe ? <p>Fiche liée : {preview.meal.recipe.name} (instantané conservé)</p> : null}
        </div> : null}
        {source.kind === "week" ? <p>Destination : {weekLabel(date)}</p> : null}
        {!preview.total ? <p>{source.kind === "week" ? "La semaine source est vide." : "Le repas source n’existe plus."}</p> : <>
          <p>{preview.total} repas source · {preview.available} à copier · {preview.conflicts.length} conflit(s)</p>
          {preview.conflicts.length ? <>
            <p className="font-semibold">Créneaux déjà occupés (conservés)</p>
            <ul className="list-disc pl-5">{preview.conflicts.map(({ date, slot }) =>
              <li key={date + slot}>{display(date)} · {mealSlots[slot]}</li>)}</ul>
          </> : null}
        </>}
      </div> : null}
      {error ? <p role="alert" className="rounded-xl bg-rose-50 p-2 text-rose-900">{error}</p> : null}
      <div className="flex flex-wrap justify-end gap-1.5">
        <button type="button" className={button} disabled={busy} onClick={close}>Annuler</button>
        {preview && !preview.available ? <button type="button" className={button} onClick={() => void send("preview")}>Actualiser l’aperçu</button>
          : <button type="submit" className="min-h-11 rounded-xl bg-violet-700 px-3 text-white disabled:opacity-50" disabled={busy}>
            {busy ? "Chargement…" : preview ? "Copier uniquement les créneaux libres" : "Afficher l’aperçu"}
          </button>}
      </div>
    </form>
  </dialog>;
}
