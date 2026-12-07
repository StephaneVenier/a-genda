import type { Timestamp } from "firebase/firestore";
import type { OccurrenceInfo } from "./recurrence.ts";

export const zone = "Europe/Paris";
export const categories = {
  family: ["Famille", "violet", "bg-violet-100 text-violet-900"],
  work: ["Travail", "blue", "bg-blue-100 text-blue-900"],
  school: ["École", "yellow", "bg-yellow-100 text-yellow-900"],
  sport: ["Sport", "green", "bg-green-100 text-green-900"],
  health: ["Santé", "pink", "bg-pink-100 text-pink-900"],
  leisure: ["Loisirs", "orange", "bg-orange-100 text-orange-900"],
  admin: ["Administratif", "slate", "bg-slate-200 text-slate-800"],
  other: ["Autre", "gray", "bg-gray-100 text-gray-800"],
} as const;
export const profileColors = ["violet", "blue", "green", "pink", "orange"] as const;
export type ProfileColor = typeof profileColors[number];
export type Category = keyof typeof categories;
export type PersonRef = { kind: "account" | "familyProfile"; id: string };
export type FamilyProfile = {
  id: string; displayName: string; color: ProfileColor; avatar: string; archived: boolean;
  createdBy: string; createdAt: Timestamp; updatedAt: Timestamp;
};
// Both kinds use exclusive end instants for overlap queries. All-day dates are
// also stored verbatim as civil dates, independent of the device time zone.
export type CalendarEvent = {
  id: string; title: string; description: string; location: string;
  startAt: Timestamp; endAt: Timestamp; allDay: boolean; startDate: string | null; endDate: string | null;
  timeZone: string; category: string; color: string; categoryLabel?: string | null;
  attribution: "group" | "people"; people: PersonRef[];
  createdBy: string; updatedBy: string; createdAt: Timestamp; updatedAt: Timestamp;
  recurrence?: OccurrenceInfo;
};

const local = new Intl.DateTimeFormat("sv-SE", {
  timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
export function parisLocal(ms: number) {
  return local.format(ms).replace(" ", "T");
}

export function parisInstant(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw new Error("invalid-date");
  const utc = Date.parse(value + "Z");
  if (!Number.isFinite(utc)) throw new Error("invalid-date");
  // Sample offsets on both sides of a possible transition, then round-trip.
  const offsets = [-86400000, 0, 86400000].map((delta) => {
    const sample = utc + delta;
    return Date.parse(parisLocal(sample) + "Z") - sample;
  });
  const matches = [...new Set(offsets)].map((offset) => utc - offset)
    .filter((ms) => parisLocal(ms) === value).sort((a, b) => a - b);
  if (!matches.length) throw new Error("invalid-date");
  return matches[0]; // During the autumn fold, choose the first occurrence.
}
