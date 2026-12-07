import { parisInstant, parisLocal } from "./calendarModel.ts";

export const views = { month: "Mois", week: "Semaine", day: "Jour", list: "Liste" } as const;
export type View = keyof typeof views;
export const civilDate = (date: Date) => date.toISOString().slice(0, 10);
export const plusDays = (date: Date, count: number) => new Date(date.getTime() + count * 86400000);
export const today = (now = Date.now()) => new Date(parisLocal(now).slice(0, 10) + "T00:00Z");
export const monday = (date: Date) => plusDays(date, -((date.getUTCDay() + 6) % 7));
const monthStart = (date: Date, delta = 0) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + delta, 1));

export function moveDate(view: View, date: Date, delta: number) {
  if (view === "month") {
    const next = monthStart(date, delta);
    return plusDays(next, Math.min(date.getUTCDate(), plusDays(monthStart(next, 1), -1).getUTCDate()) - 1);
  }
  return plusDays(date, delta * (view === "week" ? 7 : view === "list" ? 30 : 1));
}

export function calendarPeriod(view: View, date: Date) {
  const first = view === "month" ? monthStart(date) : view === "week" ? monday(date) : date;
  const last = view === "month" ? monthStart(date, 1) : plusDays(first, view === "week" ? 7 : view === "list" ? 30 : 1);
  const from = view === "month" ? monday(first) : first;
  const to = view === "month" ? plusDays(monday(plusDays(last, -1)), 7) : last;
  const days = Array.from({ length: Math.round((+to - +from) / 86400000) }, (_, index) => plusDays(from, index));
  return { first, last, from, to, days };
}

export const midnight = (date: Date) => parisInstant(civilDate(date) + "T00:00");

type Interval = { startAt: { toMillis(): number }; endAt: { toMillis(): number } };

export function sliceDay(event: Interval, start: number, end: number) {
  const from = Math.max(start, event.startAt.toMillis());
  const to = Math.min(end, event.endAt.toMillis());
  return from < to ? { from, to } : null;
}

export function overlapsDays(event: Interval) {
  return parisLocal(event.startAt.toMillis()).slice(0, 10) !== parisLocal(event.endAt.toMillis() - 1).slice(0, 10);
}

export function layoutIntervals<T extends { from: number; to: number }>(items: T[]) {
  const sorted = [...items].sort((a, b) => a.from - b.from || b.to - a.to);
  const result: (T & { lane: number; lanes: number })[] = [];
  let ends: number[] = [];
  let clusterEnd = -Infinity;
  let clusterStart = 0;
  function finish() {
    for (let i = clusterStart; i < result.length; i++) result[i].lanes = ends.length;
  }
  for (const item of sorted) {
    if (item.from >= clusterEnd) {
      finish();
      clusterStart = result.length;
      clusterEnd = -Infinity;
      ends = [];
    }
    const available = ends.findIndex((end) => end <= item.from);
    const lane = available === -1 ? ends.length : available;
    ends[lane] = item.to;
    clusterEnd = Math.max(clusterEnd, item.to);
    result.push({ ...item, lane, lanes: 1 });
  }
  finish();
  return result;
}
