import type { CalendarEvent, PersonRef } from "./calendarModel.ts";

export type Filters = { categories: string[]; people: string[]; mode: "all" | "mine" | "people" };
export const emptyFilters: Filters = { categories: [], people: [], mode: "all" };
export const personKey = ({ kind, id }: PersonRef) => kind + ":" + id;
export const filterKey = (groupId: string, uid: string) => "a-genda:filters:" + uid + ":" + groupId;

export function readFilters(storage: Pick<Storage, "getItem">, key: string): Filters {
  try {
    const data = JSON.parse(storage.getItem(key) ?? "null");
    const entries = (value: unknown) => Array.isArray(value)
      ? [...new Set(value.filter((id): id is string => typeof id === "string" && id.length <= 160))] : [];
    if (data) return {
      categories: entries(data.categories), people: entries(data.people),
      mode: data.mode === "mine" || data.mode === "people" ? data.mode : "all",
    };
  } catch { /* Invalid or blocked storage defaults to no filters. */ }
  return emptyFilters;
}

export function filterEvents<T extends Pick<CalendarEvent, "category" | "attribution" | "people">>(
  events: T[], filters: Filters, uid: string | undefined,
) {
  const categories = new Set(filters.categories);
  const people = new Set(filters.people);
  return events.filter((event) => {
    if (categories.size && !categories.has(event.category)) return false;
    if (filters.mode === "all" || event.attribution === "group") return true;
    if (filters.mode === "mine") return event.people.some((person) => person.kind === "account" && person.id === uid);
    return event.people.some((person) => people.has(personKey(person)));
  });
}
