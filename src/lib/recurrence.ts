import { parisInstant, parisLocal } from "./calendarModel.ts";
import type { CalendarEvent } from "./calendarModel.ts";

export const frequencies = ["daily", "weekly", "monthly", "yearly"] as const;
export const maxOccurrences = 5000;
export const maxExceptions = 32;
export const resultLimit = 200;
export const weekdays = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
const DAY = 86400000;
const civil = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const stamp = (date: string) => Date.parse(date + "T00:00Z");
export const weekday = (date: string) => (new Date(stamp(date)).getUTCDay() + 6) % 7;
const isDate = (date: unknown): date is string => typeof date === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(stamp(date)) && civil(stamp(date)) === date;

export type Rule = {
  version: 1;
  frequency: typeof frequencies[number];
  interval: number;
  days: number[];
  end: { type: "never" } | { type: "until"; date: string } | { type: "count"; count: number };
};
export type Scope = "one" | "following" | "all";
export type Schedule = { start: string; end: string; rule: Rule; before: string | null };
export type Occurrence = { key: string; start: number; end: number; rank: number };
export type Series<T> = Schedule & {
  lineage: string; revision: number; from: string | null;
  last?: string | null;
  exceptions: { key: string; replacement: T | null }[];
};
export type OccurrenceInfo = {
  masterId: string; key: string; revision: number; rule: Rule;
  original: { start: string; end: string };
  schedule: Schedule;
  template: Pick<CalendarEvent, "title" | "location" | "description" | "allDay" | "category" | "categoryLabel" | "color" | "attribution" | "people"> &
    { start: string; end: string };
};

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid-recurrence");
  return value as Record<string, unknown>;
}
const integer = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

export function parseRule(value: unknown, start: string): Rule {
  const { version, frequency, interval, days, end } = object(value);
  if (version !== 1 || !frequencies.includes(frequency as Rule["frequency"]) || !integer(interval, 1, 52) ||
      !Array.isArray(days) || days.length > 7 || !days.every((day) => integer(day, 0, 6)) ||
      new Set(days).size !== days.length ||
      (frequency === "weekly" ? !days.includes(weekday(start.slice(0, 10))) : days.length > 0) ||
      !isDate(start.slice(0, 10)) || start < "1900" || start >= "9900") throw new Error("invalid-recurrence");
  const ending = object(end);
  let normalized: Rule["end"];
  if (ending.type === "never") normalized = { type: "never" };
  else if (ending.type === "count" && integer(ending.count, 1, maxOccurrences)) normalized = { type: "count", count: ending.count };
  else if (ending.type === "until" && isDate(ending.date) && ending.date >= start.slice(0, 10) && ending.date < "9900") {
    normalized = { type: "until", date: ending.date };
  } else throw new Error("invalid-recurrence");
  return { version, frequency: frequency as Rule["frequency"], interval, days: [...days].sort((a, b) => a - b), end: normalized };
}

function* candidates(schedule: Schedule, from: string, to: string) {
  const { frequency, interval, days } = schedule.rule;
  const anchor = stamp(schedule.start.slice(0, 10));
  const first = new Date(anchor);
  const lower = new Date(stamp(from));
  if (frequency === "daily" || frequency === "weekly") {
    const weekly = frequency === "weekly";
    const base = weekly ? anchor - weekday(civil(anchor)) * DAY : anchor;
    const step = interval * (weekly ? 7 : 1) * DAY;
    for (let bucket = base + Math.max(0, Math.floor((+lower - base) / step)) * step; bucket < stamp(to); bucket += step) {
      for (const day of weekly ? days : [0]) {
        const ms = bucket + day * DAY;
        if (ms >= anchor && ms >= +lower && ms < stamp(to)) yield civil(ms);
      }
    }
  } else {
    const month = (date: Date) => date.getUTCFullYear() * 12 + date.getUTCMonth();
    const base = month(first);
    const step = interval * (frequency === "yearly" ? 12 : 1);
    const last = month(new Date(stamp(to) - 1));
    for (let i = base + Math.max(0, Math.floor((month(lower) - base) / step)) * step; i <= last; i += step) {
      const date = new Date(Date.UTC(Math.floor(i / 12), i % 12, first.getUTCDate()));
      if (month(date) === i && +date >= +lower && +date < stamp(to)) yield civil(+date);
    }
  }
}

export const civilSpan = ({ start, end }: Pick<Schedule, "start" | "end">) =>
  (stamp(end.slice(0, 10)) - stamp(start.slice(0, 10))) / DAY;

export function* occurrences(schedule: Schedule, from: string, to: string): Generator<Occurrence> {
  const { start, end, rule, before } = schedule;
  const cap = rule.end.type === "count" ? rule.end.count : null;
  const until = rule.end.type === "until" ? civil(stamp(rule.end.date) + DAY) : to;
  const stop = [to, until, before ?? to].sort()[0];
  const anchor = start.slice(0, 10);
  const span = civilSpan(schedule);
  let rank = 0;
  for (const key of candidates(schedule, cap === null ? from : anchor, stop)) {
    let first: number, last: number;
    try {
      first = parisInstant(key + (start.slice(10) || "T00:00"));
      last = parisInstant(civil(stamp(key) + span * DAY) + (end.slice(10) || "T00:00"));
    } catch { continue; } // A wall-clock endpoint falls in the spring gap.
    if (last <= first) continue;
    rank++;
    if (key >= from) yield { key, start: first, end: last, rank };
    if (rank === cap) return;
  }
}

export function findOccurrence(schedule: Schedule, key: unknown) {
  if (!isDate(key) || key < schedule.start.slice(0, 10) || key >= "9998") return undefined;
  return occurrences(schedule, key, civil(stamp(key) + DAY)).next().value as Occurrence | undefined;
}

export function remainingRule(rule: Rule, rank: number): Rule {
  return rule.end.type === "count"
    ? { ...rule, end: { type: "count", count: rule.end.count - rank + 1 } }
    : rule;
}

export function expandEvents(
  docs: (CalendarEvent & { series?: Series<Omit<CalendarEvent, "id">> })[],
  start: number, end: number, timestamp: (ms: number) => CalendarEvent["startAt"],
) {
  const items: CalendarEvent[] = [];
  let incomplete = docs.length > resultLimit;
  const overlaps = (a: number, b: number) => a < end && b > start;
  for (const { series, ...event } of docs.slice(0, resultLimit)) {
    if (!series) { items.push(event); continue; }
    if (series.rule.version !== 1) { incomplete = true; continue; }
    // The server already resolved the last valid date for count-limited series.
    const window: Schedule = series.last && series.rule.end.type === "count"
      ? { start: series.start, end: series.end, before: series.before,
        rule: { ...series.rule, end: { type: "until", date: series.last } } } : series;
    const exceptions = new Map(series.exceptions.map((item) => [item.key, item.replacement]));
    const from = civil(stamp(parisLocal(start).slice(0, 10)) - civilSpan(series) * DAY);
    const to = civil(stamp(parisLocal(end - 1).slice(0, 10)) + DAY);
    const add = (slot: Occurrence, item: Omit<CalendarEvent, "id">) => items.push({
      ...item, id: series.lineage + ":" + slot.key,
      recurrence: { masterId: event.id, key: slot.key, revision: series.revision, rule: series.rule,
        original: { start: parisLocal(slot.start), end: parisLocal(slot.end) },
        schedule: { start: series.start, end: series.end, before: series.before, rule: series.rule },
        template: { title: event.title, description: event.description, location: event.location, allDay: event.allDay,
          category: event.category, categoryLabel: event.categoryLabel, color: event.color,
          people: event.people, attribution: event.attribution, start: series.start, end: series.end } },
    });
    for (const [key, item] of exceptions) {
      if (item && overlaps(item.startAt.toMillis(), item.endAt.toMillis())) {
        const slot = findOccurrence(window, key);
        if (slot) add(slot, item);
        else incomplete = true;
      }
    }
    for (const slot of occurrences(window, from, to)) {
      if (!exceptions.has(slot.key) && overlaps(slot.start, slot.end)) add(slot, {
        ...event, startAt: timestamp(slot.start), endAt: timestamp(slot.end),
        startDate: event.allDay ? slot.key : null,
        endDate: event.allDay ? civil(stamp(slot.key) + civilSpan(series) * DAY) : null,
      });
    }
  }
  items.sort((a, b) => a.startAt.toMillis() - b.startAt.toMillis() || a.id.localeCompare(b.id));
  return { items: items.slice(0, resultLimit), incomplete: incomplete || items.length > resultLimit };
}

export function ruleLabel(rule: Rule) {
  const unit = { daily: "jour(s)", weekly: "semaine(s)", monthly: "mois", yearly: "an(s)" };
  const base = rule.interval === 1 ? { daily: "Chaque jour", weekly: "Chaque semaine", monthly: "Chaque mois", yearly: "Chaque année" }[rule.frequency]
    : `Tous les ${rule.interval} ${unit[rule.frequency]}`;
  const days = rule.days.length ? " · " + rule.days.map((day) => weekdays[day]).join(", ") : "";
  const end = rule.end.type === "until" ? " · jusqu’au " + rule.end.date.split("-").reverse().join("/")
    : rule.end.type === "count" ? ` · ${rule.end.count} occurrence(s)` : " · sans date de fin";
  return base + days + end;
}
