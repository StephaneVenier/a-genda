"use client";

import { useEffect, useRef } from "react";
import { parisInstant, parisLocal, zone } from "../../src/lib/calendarModel";
import { categoryDisplay } from "../../src/lib/calendarCategories";
import type { CalendarEvent } from "../../src/lib/calendarModel";
import { civilDate, layoutIntervals, midnight, overlapsDays, plusDays, sliceDay } from "../../src/lib/calendarViews";

const hour = 3600000;
const hourHeight = 56;
const dayTitle = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const shortDay = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", timeZone: "UTC" });
const time = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: zone });
const stamp = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZoneName: "shortOffset", timeZone: zone });

type Props = {
  days: Date[];
  events: CalendarEvent[];
  selected: Date;
  now?: number;
  open: (item: CalendarEvent) => void;
  select: (date: Date) => void;
};

function dayEvents(events: CalendarEvent[], day: Date) {
  const start = midnight(day);
  const end = midnight(plusDays(day, 1));
  return events.flatMap((item) => {
    const segment = sliceDay(item, start, end);
    return segment ? [{ item, ...segment }] : [];
  }).sort((a, b) => a.from - b.from || Number(b.item.allDay) - Number(a.item.allDay));
}

function timeForDay(item: CalendarEvent, day: Date) {
  if (item.allDay) return "Journée entière";
  const start = midnight(day);
  const end = midnight(plusDays(day, 1));
  const part = sliceDay(item, start, end);
  if (!part) return "";
  const begin = time.format(part.from);
  return `${begin} – ${part.to === end ? "24:00" : time.format(part.to)}`;
}

export function EventList({ days, events, open, attribution, showEmpty = false }: Pick<Props, "days" | "events" | "open"> & {
  attribution: (event: CalendarEvent) => string; showEmpty?: boolean;
}) {
  return <div className="space-y-3">
    {days.map((day) => {
      const entries = dayEvents(events, day);
      if (!entries.length && !showEmpty) return null;
      return <section key={civilDate(day)} className="glass-card space-y-2 p-4">
        <h3 className="font-semibold capitalize">{dayTitle.format(day)}</h3>
        {!entries.length ? <p className="text-sm text-slate-600">Aucun événement ce jour.</p> : null}
        <ul className="space-y-1">
          {entries.map(({ item }) => <li key={item.id}>
            <button type="button" onClick={() => open(item)} className={`w-full rounded-xl px-3 py-2 text-left ${categoryDisplay(item).style}`}>
              <span className="block text-xs font-medium">{timeForDay(item, day)}</span>
              <strong className="block break-words text-sm">{item.recurrence ? "↻ " : ""}{item.title}</strong>
              <span className="block break-words text-xs">{attribution(item)}{item.location ? " · " + item.location : ""}</span>
            </button>
          </li>)}
        </ul>
      </section>;
    })}
  </div>;
}

export function MonthView({ days, events, selected, now, open, select }: Props) {
  const current = now === undefined ? null : parisLocal(now).slice(0, 10);
  return <section className="glass-card p-3" aria-label="Calendrier mensuel">
    <div className="grid grid-cols-7 gap-1">
      {["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"].map((name) => <span key={name} className="text-center text-xs font-semibold text-slate-600">{name}</span>)}
      {days.map((day) => {
        const key = civilDate(day);
        const entries = dayEvents(events, day);
        const active = +day === +selected;
        const isToday = key === current;
        return <div key={key} className={`min-w-0 rounded-lg border p-0.5 sm:p-1 lg:min-h-28 ${active ? "border-violet-500 bg-violet-50" : "border-slate-200"} ${day.getUTCMonth() !== selected.getUTCMonth() ? "bg-slate-50 text-slate-500" : ""}`}>
          <button type="button" aria-pressed={active} aria-current={isToday ? "date" : undefined}
            aria-label={`${dayTitle.format(day)}, ${entries.length} événement(s)`} onClick={() => select(day)}
            className="flex w-full flex-col items-center justify-center rounded-md text-xs lg:flex-row lg:justify-start">
            <span className={`grid size-6 place-items-center rounded-full ${isToday ? "bg-violet-700 font-bold text-white" : "font-semibold"}`}>{day.getUTCDate()}</span>
            {entries.length ? <span className="flex max-w-full items-center gap-0.5 lg:hidden" aria-hidden="true">
              {entries.slice(0, 2).map(({ item }) => <span key={item.id} className={`size-1.5 rounded-full border border-current ${categoryDisplay(item).style}`} />)}
              {entries.length > 2 ? <span className="text-[9px]">+{entries.length - 2}</span> : null}
            </span> : null}
          </button>
          <div className="hidden space-y-0.5 lg:block">
            {entries.slice(0, 2).map(({ item, from }) => <button key={item.id} type="button" title={item.title}
              onClick={() => open(item)} className={`block w-full truncate rounded px-1 py-1 text-left text-xs ${categoryDisplay(item).style}`}>
              {item.recurrence ? "↻ " : ""}{item.allDay ? "" : time.format(from) + " "}{item.title}
            </button>)}
            {entries.length > 2 ? <button type="button" className="text-xs font-semibold text-violet-800" onClick={() => select(day)}>+{entries.length - 2} de plus</button> : null}
          </div>
        </div>;
      })}
    </div>
  </section>;
}

export function TimeGrid({ days, events, selected, now, open, select, create }: Props & { create: (start: string, end: string) => void }) {
  const scroll = useRef<HTMLDivElement>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const selectedTime = +selected;
  const firstTime = +days[0];
  const dayCount = days.length;
  useEffect(() => {
    if (scroll.current && cursor.current) scroll.current.scrollLeft = cursor.current.offsetLeft - 52;
  }, [selectedTime, firstTime, dayCount]);
  return <section className="glass-card min-w-0 p-3" aria-label={dayCount === 1 ? "Grille journalière" : "Grille hebdomadaire"}>
    <p className="mb-2 text-xs text-slate-600 lg:hidden">{dayCount > 1 ? "Faites défiler horizontalement pour voir les autres jours." : "Touchez un créneau pour ajouter un événement."}</p>
    <div ref={scroll} className="relative max-h-[72dvh] overflow-auto rounded-xl border border-slate-200" tabIndex={0} aria-label="Créneaux et événements">
      <div className={dayCount > 1 ? "flex min-w-[72rem] lg:min-w-[44rem]" : "flex"}>
        {days.map((day) => {
          const key = civilDate(day);
          const start = midnight(day);
          const end = midnight(plusDays(day, 1));
          const hours = (end - start) / hour;
          const entries = dayEvents(events, day);
          const banners = entries.filter(({ item }) => item.allDay || (dayCount > 1 && overlapsDays(item)));
          const timed = layoutIntervals(entries.filter(({ item }) => !banners.some((banner) => banner.item.id === item.id)));
          return <div key={key} ref={+day === selectedTime ? cursor : undefined} className="min-w-0 flex-1 border-r border-slate-200 last:border-0">
            <div className="sticky top-0 z-10 border-b border-slate-200 bg-white p-1">
              <button type="button" aria-pressed={+day === selectedTime} aria-current={now !== undefined && now >= start && now < end ? "date" : undefined}
                onClick={() => select(day)} className={`w-full rounded-lg text-sm font-semibold capitalize ${+day === selectedTime ? "bg-violet-100 text-violet-900" : ""}`}>
                {shortDay.format(day)}
              </button>
              <div className="h-20 space-y-0.5 overflow-auto" aria-label="Journées entières et événements sur plusieurs jours">
                {banners.map(({ item }) => <button key={item.id} type="button" onClick={() => open(item)} title={item.title}
                  className={`block w-full truncate rounded px-1 text-left text-xs ${categoryDisplay(item).style}`}>{item.recurrence ? "↻ " : ""}{item.title}</button>)}
              </div>
            </div>
            <div className="relative" style={{ height: hours * hourHeight }}>
              {Array.from({ length: hours }, (_, h) => {
                const instant = start + h * hour;
                const local = parisLocal(instant);
                const duplicate = hours > 24 && local.endsWith("T02:00");
                const second = duplicate && parisInstant(local) !== instant;
                if (second) return <div key={instant} style={{ height: hourHeight }}
                  className="border-b border-slate-200 px-1 pt-1 text-[10px] text-slate-600"
                  title="La création utilise la première occurrence de cette heure">{stamp.format(instant)}</div>;
                return <button key={instant} type="button" onClick={() => {
                  const after = parisLocal(instant + hour);
                  // The form uses the first occurrence of repeated civil times.
                  create(local, after <= local ? key + "T03:00" : after);
                }} aria-label={`Créer le ${key} à ${duplicate ? stamp.format(instant) : time.format(instant)}`}
                  style={{ height: hourHeight }} className="flex w-full items-start border-b border-slate-200 px-1 pt-1 text-left text-[10px] text-slate-600 hover:bg-violet-50 focus-visible:bg-violet-100">
                  {duplicate ? stamp.format(instant) : time.format(instant)}
                </button>;
              })}
              <div className="pointer-events-none absolute inset-y-0 right-1 left-11">
                {timed.map(({ item, from, to, lane, lanes }) => <button key={item.id} type="button" onClick={() => open(item)}
                  aria-label={`${item.title}, ${timeForDay(item, day)}`} title={`${item.title} · ${timeForDay(item, day)}`}
                  style={{ top: (from - start) / hour * hourHeight, height: (to - from) / hour * hourHeight, minHeight: 0,
                    left: `${lane / lanes * 100}%`, width: `${100 / lanes}%` }}
                  className={`pointer-events-auto absolute overflow-hidden rounded border border-white px-1 text-left text-xs font-semibold ${categoryDisplay(item).style}`}>
                  <span className="block truncate">{item.recurrence ? "↻ " : ""}{item.title}</span><span className="block truncate font-normal">{timeForDay(item, day)}</span>
                </button>)}
              </div>
              {now !== undefined && now >= start && now < end ? <div role="img" aria-label={`Heure actuelle : ${time.format(now)}`}
                style={{ top: (now - start) / hour * hourHeight }} className="pointer-events-none absolute inset-x-0 border-t-2 border-rose-600" /> : null}
            </div>
          </div>;
        })}
      </div>
    </div>
  </section>;
}
