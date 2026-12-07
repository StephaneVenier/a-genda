"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { PageHeader } from "../_components/page-header";
import { useAuth } from "../../src/hooks/useAuth";
import { useCalendarData } from "../../src/hooks/useCalendarData";
import { categories, parisLocal, zone } from "../../src/lib/calendarModel";
import type { CalendarEvent, PersonRef } from "../../src/lib/calendarModel";
import { saveCalendar } from "../../src/lib/calendarClient";
import type { FamilyGroup } from "../../src/services/groups";
import { calendarPeriod, civilDate, midnight, moveDate, plusDays, today, views } from "../../src/lib/calendarViews";
import type { View } from "../../src/lib/calendarViews";
import { EventList, MonthView, TimeGrid } from "./calendar-views";
import { RecurrenceFields, ScopeField } from "./recurrence-fields";
import { findOccurrence, remainingRule, ruleLabel } from "../../src/lib/recurrence";
import type { Rule, Scope } from "../../src/lib/recurrence";

const button = "min-h-11 rounded-xl bg-violet-100 px-3 text-sm font-semibold text-violet-900 disabled:opacity-60";
const primary = "min-h-11 rounded-xl bg-violet-700 px-3 text-sm font-semibold text-white disabled:opacity-60";
const input = "block w-full min-w-0 rounded-xl bg-slate-100 p-2";
const dateLabel = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: zone });
const timeLabel = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: zone });
const personKey = ({ kind, id }: PersonRef) => kind + ":" + id;

const viewKey = "a-genda:calendar-view";
const viewEvent = "a-genda:calendar-view-changed";
function readView(): View {
  try {
    const saved = localStorage.getItem(viewKey);
    if (saved && Object.hasOwn(views, saved)) return saved as View;
  } catch { /* Storage can be disabled. */ }
  return "week";
}
function subscribeView(change: () => void) {
  window.addEventListener(viewEvent, change);
  window.addEventListener("storage", change);
  return () => {
    window.removeEventListener(viewEvent, change);
    window.removeEventListener("storage", change);
  };
}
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
  const savedMode = useSyncExternalStore<View>(subscribeView, readView, () => "week");
  const [temporaryMode, setTemporaryMode] = useState<View>();
  const mode = temporaryMode ?? savedMode;
  const [cursor, setCursor] = useState(() => today());
  const [now, setNow] = useState<number>();
  useEffect(() => {
    const initial = window.setTimeout(() => setNow(Date.now()), 0);
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
    };
  }, []);
  function setMode(value: View) {
    try {
      localStorage.setItem(viewKey, value);
      setTemporaryMode(undefined);
      window.dispatchEvent(new Event(viewEvent));
    } catch { setTemporaryMode(value); }
  }
  const range = calendarPeriod(mode, cursor);
  const { events, profiles } = useCalendarData(group.id, midnight(range.from), midnight(range.to));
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
  const [editing, setEditing] = useState(false);
  const [scope, setScope] = useState<Scope>("one");
  const [rule, setRule] = useState<Rule | null>(null);
  const [slot, setSlot] = useState<{ start: string; end: string }>();
  const period = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
  const civilLabel = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

  function displayPerson(person: PersonRef) {
    const match = people.find((item) => personKey(item) === personKey(person));
    return match ? match.label + (match.archived ? " (archivé)" : "") : "Ancienne personne du groupe";
  }
  const available: PersonRef[] = [...people.filter((item) => !item.archived)];
  for (const person of [...(selected?.people ?? []), ...(selected?.recurrence?.template.people ?? [])]) {
    if (!available.some((item) => personKey(item) === personKey(person))) available.push(person);
  }

  function open(event: CalendarEvent | null, preset?: { start: string; end: string }) {
    setSelected(event);
    setSlot(preset);
    setEditing(!event);
    setScope("one");
    setRule(null);
    setAllDay(event?.allDay ?? false);
    setCollective(event?.attribution !== "people");
    setRevision((value) => value + 1);
    setConfirmDelete(false);
    setFailure("");
    setNotice("");
    dialog.current?.showModal();
  }
  const recurring = selected?.recurrence;
  const template = recurring && scope !== "one" ? recurring.template : selected;
  function changeScope(next: Scope) {
    setScope(next);
    const rank = next === "following" && recurring?.rule.end.type === "count"
      ? findOccurrence(recurring.schedule, recurring.key)?.rank ?? 1 : 1;
    setRule(next === "one" || !recurring ? null : remainingRule(recurring.rule, rank));
    const defaults = next === "one" ? selected : recurring?.template;
    setAllDay(defaults?.allDay ?? false);
    setCollective(defaults?.attribution !== "people");
    setFailure("");
  }
  async function save(action: "create" | "update" | "delete", values: object) {
    if (!user || pending.current) return;
    pending.current = true;
    setBusy(true);
    setFailure("");
    try {
      await saveCalendar(user, group.id, "events", action, recurring?.masterId ?? selected?.id, recurring
        ? { ...values, scope, occurrence: recurring.key, revision: recurring.revision } : values);
      setNotice(action === "delete" ? "Événement supprimé." : "Événement enregistré.");
      dialog.current?.close();
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "Action indisponible.");
    } finally { pending.current = false; setBusy(false); }
  }

  const day = civilDate(cursor);
  const bounds = recurring && scope !== "one" ? (scope === "all" ? recurring.template : recurring.original) : null;
  const startValue = bounds?.start ?? (selected ? parisLocal(selected.startAt.toMillis()) : slot?.start ?? day + "T09:00");
  const endValue = bounds?.end ?? (selected ? parisLocal(selected.endAt.toMillis()) : slot?.end ?? day + "T10:00");
  const confirmText = !recurring || scope === "one" ? "Supprimer cet événement ?"
    : scope === "all" ? "Supprimer toute cette série, y compris ses exceptions ?"
      : "Supprimer cet événement et les suivants, y compris leurs exceptions ?";
  const attribution = (event: CalendarEvent) => event.attribution === "group" ? "Tout le groupe" : event.people.map(displayPerson).join(", ");
  const viewProps = { days: range.days, events: events?.items.slice(0, 200) ?? [], selected: cursor, now, open, select: setCursor };
  return (
    <main className="mx-auto max-w-7xl min-w-0 space-y-3 p-4 sm:p-6">
      <PageHeader title="Agenda" subtitle={group.name} action={<button type="button" className={primary} onClick={() => open(null)}>+ Nouvel événement</button>} />
      <section className="glass-card space-y-3 p-4">
        <div className="grid grid-cols-4 gap-1 sm:flex sm:flex-wrap" role="group" aria-label="Vue de l’agenda">
          {(Object.keys(views) as View[]).map((view) => <button key={view} type="button" aria-pressed={mode === view} onClick={() => setMode(view)}
            className={`min-h-11 rounded-xl px-1 text-xs font-semibold sm:px-4 sm:text-sm ${mode === view ? "bg-violet-700 text-white" : "bg-violet-50 text-violet-900"}`}>
            {views[view]}
          </button>)}
        </div>
        <h2 className="text-xl font-semibold capitalize" aria-live="polite">{mode === "month" ? period.format(range.first) : mode === "day"
          ? civilLabel.format(cursor) : `${civilLabel.format(range.first)} – ${civilLabel.format(plusDays(range.last, -1))}`}</h2>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" className={`${button} min-w-11`} aria-label="Période précédente" onClick={() => setCursor(moveDate(mode, cursor, -1))}>‹</button>
          <button type="button" className={button} onClick={() => setCursor(today())}>Aujourd’hui</button>
          <button type="button" className={`${button} min-w-11`} aria-label="Période suivante" onClick={() => setCursor(moveDate(mode, cursor, 1))}>›</button>
        </div>
      </section>
      {notice ? <p role="status" className="rounded-xl bg-emerald-50 p-3">{notice}</p> : null}
      {!events ? <p role="status">Chargement des événements…</p> : events.error ? <p role="alert">Impossible de charger les événements de cette période.</p>
        : mode === "list" && !events.items.length ? <p className="glass-card p-4">Aucun événement pour cette période.</p> : null}
      {events?.incomplete ? <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Résultats incomplets pour cette période (limite de 200 documents et de 200 événements affichés). Essayez une période plus courte.</p> : null}
      {mode === "month" ? <>
        <MonthView {...viewProps} />
        {events && !events.error ? <EventList {...viewProps} days={[cursor]} attribution={attribution} showEmpty /> : null}
      </> : mode === "list" ? <EventList {...viewProps} attribution={attribution} />
        : <TimeGrid {...viewProps} create={(start, end) => open(null, { start, end })} />}

      <dialog ref={dialog} aria-labelledby="event-title" onCancel={(event) => { if (pending.current) event.preventDefault(); }}
        className="fixed inset-x-0 bottom-0 m-0 max-h-[90dvh] w-full max-w-none overflow-auto rounded-t-3xl bg-white p-5 shadow-xl backdrop:bg-slate-900/35 sm:inset-0 sm:m-auto sm:max-w-lg sm:rounded-3xl">
        <h2 id="event-title" className="break-words text-xl font-semibold">{selected ? editing ? "Modifier l’événement" : selected.title : "Nouvel événement"}</h2>
        {selected && !editing ? <div className="mt-3 space-y-2 text-sm">
          <p className={`inline-block rounded-full px-3 py-1 ${categories[selected.category][2]}`}>{categories[selected.category][0]}</p>
          <p>{dateRange(selected)}</p>
          {recurring ? <p className="text-violet-900">↻ {ruleLabel(recurring.rule)}</p> : null}
          <p className="break-words">{attribution(selected)}</p>
          {selected.location ? <p className="break-words">{selected.location}</p> : null}
          {selected.description ? <p className="whitespace-pre-wrap break-words">{selected.description}</p> : null}
          {failure ? <p role="alert" className="text-rose-800">{failure}</p> : null}
          {confirmDelete ? <>{recurring ? <ScopeField scope={scope} change={changeScope} /> : null}
            <p className="font-semibold text-rose-800">{confirmText}</p></> : null}
          <div className="flex flex-wrap gap-2">
            {!confirmDelete ? <button type="button" className={primary} onClick={() => setEditing(true)}>Modifier</button> : null}
            <button type="button" className={button} disabled={busy} onClick={() => confirmDelete ? void save("delete", {}) : setConfirmDelete(true)}>
              {confirmDelete ? "Confirmer la suppression" : "Supprimer"}
            </button>
            <button type="button" className={button} disabled={busy} onClick={() => confirmDelete ? setConfirmDelete(false) : dialog.current?.close()}>{confirmDelete ? "Annuler" : "Fermer"}</button>
          </div>
        </div> : <form className="mt-3 space-y-3 text-sm" onSubmit={(event) => {
          event.preventDefault();
          if (confirmDelete) return;
          const form = new FormData(event.currentTarget);
          void save(selected ? "update" : "create", {
            title: form.get("title"), location: form.get("location"), description: form.get("description"),
            category: form.get("category"), start: form.get("start"), end: form.get("end"), allDay, rule,
            attribution: collective ? "group" : "people",
            people: collective ? [] : form.getAll("people").map((key) => {
              return available.find((person) => personKey(person) === key);
            }).filter((person): person is PersonRef => person !== undefined).map(({ kind, id }) => {
              return { kind, id };
            }),
          });
        }}>
          {recurring ? <ScopeField scope={scope} change={changeScope} /> : null}
          <div className="space-y-3" key={revision + ":" + scope}>
          <label className="block">Titre<input name="title" className={input} required maxLength={120} defaultValue={template?.title} /></label>
          <label className="block">Lieu (facultatif)<input name="location" className={input} maxLength={160} defaultValue={template?.location} /></label>
          <label className="block">Description (facultative)<textarea name="description" rows={2} className={input} maxLength={2000} defaultValue={template?.description} /></label>
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={allDay} onChange={(event) => setAllDay(event.target.checked)} /> Toute la journée</label>
          <div className="grid gap-2 sm:grid-cols-2" key={String(allDay)}>
          <label className="block min-w-0">Début<input name="start" type={allDay ? "date" : "datetime-local"} className={input} required defaultValue={allDay ? startValue.slice(0, 10) : startValue.length === 10 ? startValue + "T09:00" : startValue} /></label>
            <label className="block min-w-0">{allDay ? "Fin (jour exclu)" : "Fin"}<input name="end" type={allDay ? "date" : "datetime-local"} className={input} required defaultValue={allDay ? template?.allDay ? endValue.slice(0, 10) : civilDate(plusDays(new Date(startValue.slice(0, 10) + "T00:00Z"), 1)) : endValue.length === 10 ? endValue + "T10:00" : endValue} /></label>
          </div>
          <p className="text-xs text-slate-600">Fuseau horaire : Europe/Paris</p>
          {!recurring || scope !== "one" ? <RecurrenceFields rule={rule} change={setRule} series={Boolean(recurring)} /> : null}
          <label className="block">Catégorie<select name="category" className={input} defaultValue={template?.category ?? "family"}>
            {Object.entries(categories).map(([id, [label]]) => <option key={id} value={id}>{label}</option>)}
          </select></label>
          <label className="block">Attribution<select className={input} value={collective ? "group" : "people"} onChange={(event) => setCollective(event.target.value === "group")}>
            <option value="group">Tout le groupe</option><option value="people">Personnes de mon choix</option>
          </select></label>
          {!collective ? <fieldset className="rounded-xl bg-violet-50 px-3"><legend className="font-semibold">Personnes concernées</legend>
            {available.map((person) => <label key={personKey(person)} className="flex min-h-11 items-center gap-2">
              <input type="checkbox" name="people" value={personKey(person)} defaultChecked={template?.people.some((item) => personKey(item) === personKey(person))} />
              {displayPerson(person)}{person.kind === "familyProfile" ? " · Sans compte" : ""}
            </label>)}
          </fieldset> : null}
          </div>
          {failure ? <p role="alert" className="rounded-xl bg-rose-50 p-3 text-rose-800">{failure}</p> : null}
          {confirmDelete ? <p className="text-sm font-semibold text-rose-800">{confirmText}</p> : null}
          <div className="flex flex-wrap justify-end gap-2">
            {selected ? <button type="button" className="min-h-11 rounded-xl bg-rose-100 px-3 text-rose-900" disabled={busy}
              onClick={() => confirmDelete ? void save("delete", {}) : setConfirmDelete(true)}>
              {confirmDelete ? "Confirmer la suppression" : "Supprimer"}
            </button> : null}
            <button type="button" className={button} disabled={busy} onClick={() => confirmDelete ? setConfirmDelete(false) : dialog.current?.close()}>Annuler</button>
            {!confirmDelete ? <button type="submit" className={primary} disabled={busy}>{busy ? "Enregistrement…" : "Enregistrer"}</button> : null}
          </div>
        </form>}
      </dialog>
    </main>
  );
}
