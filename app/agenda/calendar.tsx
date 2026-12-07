"use client";

import { useRef, useState } from "react";
import { PageHeader } from "../_components/page-header";
import { useAuth } from "../../src/hooks/useAuth";
import { useCalendarData } from "../../src/hooks/useCalendarData";
import { categories, parisInstant, parisLocal, zone } from "../../src/lib/calendarModel";
import type { CalendarEvent, PersonRef } from "../../src/lib/calendarModel";
import { saveCalendar } from "../../src/lib/calendarClient";
import type { FamilyGroup } from "../../src/services/groups";

const button = "min-h-11 rounded-xl bg-violet-100 px-3 text-sm font-semibold text-violet-900 disabled:opacity-60";
const primary = "min-h-11 rounded-xl bg-violet-700 px-3 text-sm font-semibold text-white disabled:opacity-60";
const input = "block w-full min-w-0 rounded-xl bg-slate-100 p-2";
const dateLabel = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: zone });
const timeLabel = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: zone });
const personKey = ({ kind, id }: PersonRef) => kind + ":" + id;

function civilDate(value: Date) { return value.toISOString().slice(0, 10); }
function plusDays(date: Date, count: number) { return new Date(date.getTime() + count * 86400000); }
function dateRange(item: CalendarEvent) {
  const first = item.startAt.toMillis();
  const end = item.endAt.toMillis();
  if (item.allDay) {
    const last = end - 1;
    return `${dateLabel.format(first)}${dateLabel.format(first) === dateLabel.format(last) ? "" : " – " + dateLabel.format(last)} · Toute la journée`;
  }
  const from = dateLabel.format(first);
  const to = dateLabel.format(end);
  return `${from}, ${timeLabel.format(first)} – ${from === to ? "" : to + ", "}${timeLabel.format(end)}`;
}

export function Calendar({ group }: { group: FamilyGroup }) {
  const { user } = useAuth();
  const [mode, setMode] = useState<"week" | "month">("week");
  const [cursor, setCursor] = useState(() => new Date(parisLocal(Date.now()).slice(0, 10) + "T00:00Z"));
  const from = mode === "month" ? new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth(), 1))
    : plusDays(cursor, -((cursor.getUTCDay() + 6) % 7));
  const to = mode === "month" ? new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1)) : plusDays(from, 7);
  const { events, profiles } = useCalendarData(group.id, parisInstant(civilDate(from) + "T00:00"), parisInstant(civilDate(to) + "T00:00"));
  const people = [
    ...group.members.map((person) => ({ kind: "account" as const, id: person.uid, label: person.displayName || "Membre", archived: false })),
    ...(profiles?.items ?? []).map((person) => ({ kind: "familyProfile" as const, id: person.id, label: person.displayName, archived: person.archived })),
  ];
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef(false);
  const [selected, setSelected] = useState<CalendarEvent | null>(null);
  const [revision, setRevision] = useState(0);
  const [allDay, setAllDay] = useState(false);
  const [collective, setCollective] = useState(true);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const period = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
  const civilLabel = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

  function displayPerson(person: PersonRef) {
    const match = people.find((item) => personKey(item) === personKey(person));
    return match ? match.label + (match.archived ? " (archivé)" : "") : "Ancienne personne du groupe";
  }
  const available: PersonRef[] = [...people.filter((item) => !item.archived)];
  for (const person of selected?.people ?? []) {
    if (!available.some((item) => personKey(item) === personKey(person))) available.push(person);
  }

  function open(event: CalendarEvent | null) {
    setSelected(event);
    setAllDay(event?.allDay ?? false);
    setCollective(event?.attribution !== "people");
    setRevision((value) => value + 1);
    setConfirmDelete(false);
    setFailure("");
    setNotice("");
    dialog.current?.showModal();
  }
  async function save(action: "create" | "update" | "delete", values: object) {
    if (!user || pending.current) return;
    pending.current = true;
    setBusy(true);
    setFailure("");
    try {
      await saveCalendar(user, group.id, "events", action, selected?.id, values);
      setNotice(action === "delete" ? "Événement supprimé." : "Événement enregistré.");
      dialog.current?.close();
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "Action indisponible.");
    } finally { pending.current = false; setBusy(false); }
  }

  function move(delta: number) {
    setCursor(mode === "month" ? new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + delta, 1)) : plusDays(from, delta * 7));
  }

  const day = civilDate(cursor);
  const startValue = selected ? parisLocal(selected.startAt.toMillis()) : day + "T09:00";
  const endValue = selected ? parisLocal(selected.endAt.toMillis()) : day + "T10:00";
  return (
    <main className="mx-auto max-w-5xl space-y-4 p-4 sm:p-6">
      <PageHeader title="Agenda" subtitle={group.name} action={<button type="button" className={primary} onClick={() => open(null)}>+ Nouvel événement</button>} />
      <section className="glass-card space-y-3 p-4">
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} aria-pressed={mode === "week"} onClick={() => setMode("week")}>Semaine</button>
          <button type="button" className={button} aria-pressed={mode === "month"} onClick={() => setMode("month")}>Mois</button>
        </div>
        <h2 className="text-xl font-semibold capitalize">{mode === "month" ? period.format(from) : `${civilLabel.format(from)} – ${civilLabel.format(plusDays(to, -1))}`}</h2>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} aria-label="Période précédente" onClick={() => move(-1)}>Précédent</button>
          <button type="button" className={button} onClick={() => setCursor(new Date(parisLocal(Date.now()).slice(0, 10) + "T00:00Z"))}>Aujourd’hui</button>
          <button type="button" className={button} aria-label="Période suivante" onClick={() => move(1)}>Suivant</button>
        </div>
      </section>
      {notice ? <p role="status" className="rounded-xl bg-emerald-50 p-3">{notice}</p> : null}
      {!events ? <p role="status">Chargement des événements…</p> : events.error ? <p role="alert">Impossible de charger cet agenda. Vérifiez votre accès et réessayez.</p>
        : !events.items.length ? <p className="glass-card p-4">Aucun événement pour cette période.</p> : null}
      {events && events.items.length > 200 ? <p role="status">Plus de 200 événements correspondent. Choisissez une période plus courte pour en voir davantage.</p> : null}
      <ul className="space-y-3">
        {events?.items.slice(0, 200).map((event) => (
          <li key={event.id} className="glass-card space-y-2 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h3 className="min-w-0 break-words text-lg font-semibold">{event.title}</h3>
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${categories[event.category][2]}`}>{categories[event.category][0]}</span>
            </div>
            <p className="text-sm font-medium">{dateRange(event)}</p>
            {event.location ? <p className="break-words text-sm text-slate-600">{event.location}</p> : null}
            {event.description ? <p className="whitespace-pre-wrap break-words text-sm text-slate-700">{event.description}</p> : null}
            <p className="break-words text-sm text-violet-900">{event.attribution === "group" ? "Tout le groupe" : event.people.map(displayPerson).join(", ")}</p>
            <button type="button" className={button} onClick={() => open(event)}>Modifier</button>
          </li>
        ))}
      </ul>

      <dialog ref={dialog} aria-labelledby="event-title" onCancel={(event) => { if (pending.current) event.preventDefault(); }}
        className="fixed inset-x-0 bottom-0 m-0 max-h-[90dvh] w-full max-w-none overflow-auto rounded-t-3xl bg-white p-5 shadow-xl backdrop:bg-slate-900/35 sm:inset-0 sm:m-auto sm:max-w-lg sm:rounded-3xl">
        <h2 id="event-title" className="text-xl font-semibold">{selected ? "Modifier l’événement" : "Nouvel événement"}</h2>
        <form key={revision} className="mt-3 space-y-3 text-sm" onSubmit={(event) => {
          event.preventDefault();
          if (confirmDelete) return;
          const form = new FormData(event.currentTarget);
          void save(selected ? "update" : "create", {
            title: form.get("title"), location: form.get("location"), description: form.get("description"),
            category: form.get("category"), start: form.get("start"), end: form.get("end"), allDay,
            attribution: collective ? "group" : "people",
            people: collective ? [] : form.getAll("people").map((key) => {
              return available.find((person) => personKey(person) === key);
            }).filter((person): person is PersonRef => person !== undefined).map(({ kind, id }) => {
              return { kind, id };
            }),
          });
        }}>
          <label className="block">Titre<input name="title" className={input} required maxLength={120} defaultValue={selected?.title} /></label>
          <label className="block">Lieu (facultatif)<input name="location" className={input} maxLength={160} defaultValue={selected?.location} /></label>
          <label className="block">Description (facultative)<textarea name="description" rows={2} className={input} maxLength={2000} defaultValue={selected?.description} /></label>
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={allDay} onChange={(event) => setAllDay(event.target.checked)} /> Toute la journée</label>
          <div className="grid gap-2 sm:grid-cols-2" key={String(allDay)}>
            <label className="block min-w-0">Début<input name="start" type={allDay ? "date" : "datetime-local"} className={input} required defaultValue={allDay ? startValue.slice(0, 10) : startValue} /></label>
            <label className="block min-w-0">{allDay ? "Fin (jour exclu)" : "Fin"}<input name="end" type={allDay ? "date" : "datetime-local"} className={input} required defaultValue={allDay ? selected?.endDate ?? civilDate(plusDays(cursor, 1)) : endValue} /></label>
          </div>
          <p className="text-xs text-slate-600">Fuseau horaire : Europe/Paris</p>
          <label className="block">Catégorie<select name="category" className={input} defaultValue={selected?.category ?? "family"}>
            {Object.entries(categories).map(([id, [label]]) => <option key={id} value={id}>{label}</option>)}
          </select></label>
          <label className="block">Attribution<select className={input} value={collective ? "group" : "people"} onChange={(event) => setCollective(event.target.value === "group")}>
            <option value="group">Tout le groupe</option><option value="people">Personnes de mon choix</option>
          </select></label>
          {!collective ? <fieldset className="rounded-xl bg-violet-50 px-3"><legend className="font-semibold">Personnes concernées</legend>
            {available.map((person) => <label key={personKey(person)} className="flex min-h-11 items-center gap-2">
              <input type="checkbox" name="people" value={personKey(person)} defaultChecked={selected?.people.some((item) => personKey(item) === personKey(person))} />
              {displayPerson(person)}{person.kind === "familyProfile" ? " · Sans compte" : ""}
            </label>)}
          </fieldset> : null}
          {failure ? <p role="alert" className="rounded-xl bg-rose-50 p-3 text-rose-800">{failure}</p> : null}
          {confirmDelete ? <p className="text-sm font-semibold text-rose-800">Supprimer définitivement « {selected?.title} » ?</p> : null}
          <div className="flex flex-wrap justify-end gap-2">
            {selected ? <button type="button" className="min-h-11 rounded-xl bg-rose-100 px-3 text-rose-900" disabled={busy}
              onClick={() => confirmDelete ? void save("delete", {}) : setConfirmDelete(true)}>
              {confirmDelete ? "Confirmer la suppression" : "Supprimer"}
            </button> : null}
            <button type="button" className={button} disabled={busy} onClick={() => confirmDelete ? setConfirmDelete(false) : dialog.current?.close()}>Annuler</button>
            {!confirmDelete ? <button type="submit" className={primary} disabled={busy}>{busy ? "Enregistrement…" : "Enregistrer"}</button> : null}
          </div>
        </form>
      </dialog>
    </main>
  );
}
