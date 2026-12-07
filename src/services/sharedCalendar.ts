import { FieldValue, Timestamp } from "firebase-admin/firestore";
import type { Firestore } from "firebase-admin/firestore";
import { categories, parisInstant, parisLocal, profileColors, zone } from "../lib/calendarModel.ts";
import type { Category, PersonRef, ProfileColor } from "../lib/calendarModel.ts";
import { GroupDeletionError as CalendarError } from "./deleteFamilyGroup.ts";
import { findOccurrence, remainingRule } from "../lib/recurrence.ts";
import type { Series } from "../lib/recurrence.ts";
import { readRule, seriesError, seriesFields, setException } from "./calendarSeries.ts";
import { customCategoryId, customPrefix, paletteColor } from "../lib/calendarCategories.ts";

const invalid = (code = "invalid-fields") => new CalendarError(400, code);
const validId = (id: unknown): id is string =>
  typeof id === "string" && /^[^/]{1,128}$/.test(id) && ![".", ".."].includes(id);

function field(data: Record<string, unknown>, key: string, max: number, required = false) {
  const value = data[key];
  if (typeof value !== "string" || value.length > max || (required && !value.trim())) throw invalid();
  return value.trim();
}

export function eventInput(data: Record<string, unknown>) {
  const { allDay, category, attribution } = data;
  if (typeof allDay !== "boolean" || typeof category !== "string" || (!Object.hasOwn(categories, category) && !customCategoryId(category)) ||
      (attribution !== "group" && attribution !== "people") || !Array.isArray(data.people) || data.people.length > 30) throw invalid();
  const people: PersonRef[] = data.people.map((person: unknown) => {
    if (!person || typeof person !== "object" || !("kind" in person) || !("id" in person) ||
      (person.kind !== "account" && person.kind !== "familyProfile") || !validId(person.id)) throw invalid();
    return { kind: person.kind, id: person.id };
  });
  if ((attribution === "group" ? people.length !== 0 : people.length === 0) ||
      new Set(people.map(({ kind, id }) => kind + ":" + id)).size !== people.length) throw invalid();
  const start = field(data, "start", 16, true);
  const end = field(data, "end", 16, true);
  let startAt: Timestamp;
  let endAt: Timestamp;
  try {
    if (allDay && (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end))) throw invalid();
    startAt = Timestamp.fromMillis(parisInstant(allDay ? start + "T00:00" : start));
    endAt = Timestamp.fromMillis(parisInstant(allDay ? end + "T00:00" : end));
    if (startAt.toMillis() >= endAt.toMillis()) throw invalid();
  } catch { throw invalid("invalid-date"); }
  return {
    title: field(data, "title", 120, true), description: field(data, "description", 2000),
    location: field(data, "location", 160), allDay, category,
    color: Object.hasOwn(categories, category) ? categories[category as Category][1] : "gray",
    categoryLabel: null as string | null, attribution, people, startAt, endAt,
    startDate: allDay ? start : null, endDate: allDay ? end : null, timeZone: zone,
  };
}

type StoredEvent = ReturnType<typeof eventInput> & { createdBy: string; createdAt: Timestamp; updatedBy: string; updatedAt: Timestamp };

export async function writeCalendar(
  db: Firestore, actor: { uid: string; email_verified?: boolean }, groupId: string,
  resource: "events" | "familyProfiles" | "calendarCategories", action: "create" | "update" | "delete",
  id: unknown, data: Record<string, unknown>,
) {
  if (!actor.email_verified) throw new CalendarError(403, "forbidden");
  if (!/^[A-Za-z0-9]{20}$/.test(groupId) || !["events", "familyProfiles", "calendarCategories"].includes(resource) ||
      !["create", "update", "delete"].includes(action) || (action !== "create" && !validId(id))) throw invalid();
  if (resource === "calendarCategories" && action !== "create" && !customCategoryId(customPrefix + id)) throw invalid("invalid-category");
  const group = db.collection("groups").doc(groupId);
  const items = group.collection(resource);
  const ref = action === "create" ? items.doc() : items.doc(id as string);
  const replacementId = await db.runTransaction(async (tx) => {
    const [parent, membership, previous] = await Promise.all([
      tx.get(group), tx.get(group.collection("members").doc(actor.uid)), tx.get(ref),
    ]);
    if (!parent.exists || membership.get("uid") !== actor.uid || !["owner", "admin", "member"].includes(membership.get("role"))) {
      throw new CalendarError(403, "forbidden");
    }
    if (resource !== "events" && (action === "delete" || !["owner", "admin"].includes(membership.get("role")))) {
      throw new CalendarError(403, "forbidden");
    }
    if (action !== "create" && !previous.exists) throw new CalendarError(404, "not-found");
    const series: Series<StoredEvent> | undefined = resource === "events" ? previous.get("series") : undefined;
    const { scope, occurrence, revision } = data;
    const slot = series && findOccurrence(series, occurrence);
    if (series && (!slot || series.revision !== revision || (scope !== "one" && scope !== "following" && scope !== "all"))) {
      throw seriesError("stale-series", 409);
    }
    if (!series && (scope !== undefined || occurrence !== undefined || revision !== undefined)) throw seriesError("stale-series", 409);
    const now = FieldValue.serverTimestamp();
    const stamp = { updatedAt: now, updatedBy: actor.uid };
    const prefix = series && slot && {
      ...series, before: slot.key, revision: series.revision + 1,
      exceptions: series.exceptions.filter((item) => item.key < slot.key),
    };
    function truncate() {
      if (!prefix) return;
      if (prefix.start.slice(0, 10) === prefix.before) tx.delete(ref);
      else tx.update(ref, { ...seriesFields(prefix), ...stamp });
    }
    if (action === "delete") {
      if (series && slot && scope === "one") tx.update(ref, { ...seriesFields(setException(series, slot.key, null)), ...stamp });
      else if (series && scope === "following") truncate();
      else tx.delete(ref);
      return;
    }
    let values;
    if (resource === "calendarCategories") {
      if (!paletteColor(data.color) || typeof data.archived !== "boolean" || (action === "create" && data.archived)) {
        throw invalid("invalid-category");
      }
      const name = field(data, "name", 40, true);
      if (/[\p{Cc}\p{Cf}]/u.test(name)) throw invalid("invalid-category");
      values = { name, color: data.color, archived: data.archived, updatedBy: actor.uid };
    } else if (resource === "familyProfiles") {
      if (!profileColors.includes(data.color as ProfileColor) || typeof data.archived !== "boolean") throw invalid();
      values = { displayName: field(data, "displayName", 80, true), avatar: field(data, "avatar", 12), color: data.color, archived: data.archived };
    } else {
      const event = eventInput(data);
      const exception = series && slot ? series.exceptions.find((item) => item.key === slot.key)?.replacement : undefined;
      if (customCategoryId(event.category)) {
        const historicEvent = scope === "one" && exception ? exception : previous.data();
        if (historicEvent?.category === event.category) {
          event.categoryLabel = historicEvent.categoryLabel ?? null;
          event.color = paletteColor(historicEvent.color) ? historicEvent.color : "gray";
        } else {
          const category = await tx.get(group.collection("calendarCategories").doc(event.category.slice(customPrefix.length)));
          if (!category.exists || category.get("archived") !== false || !paletteColor(category.get("color")) ||
              typeof category.get("name") !== "string") throw invalid("invalid-category");
          event.categoryLabel = category.get("name");
          event.color = category.get("color");
        }
      }
      const historic: PersonRef[] = scope === "one" && exception ? exception.people : previous.get("people") ?? [];
      await Promise.all(event.people.map(async ({ kind, id }) => {
        if (historic.some((person) => person.kind === kind && person.id === id)) return;
        const person = await tx.get(group.collection(kind === "account" ? "members" : "familyProfiles").doc(id));
        if (!person.exists || (kind === "familyProfile" && person.get("archived") !== false)) throw invalid("invalid-person");
      }));
      const start = String(data.start).trim(), end = String(data.end).trim();
      const rule = series && scope === "one" ? null : readRule(data.rule, start);
      values = { ...event, updatedBy: actor.uid };
      if (series && slot) {
        if (scope === "one") {
          const replacement = { ...event, createdAt: previous.get("createdAt"), createdBy: previous.get("createdBy"),
            updatedAt: Timestamp.now(), updatedBy: actor.uid };
          tx.update(ref, { ...seriesFields(setException(series, slot.key, replacement)), ...stamp });
          return;
        }
        const from = scope === "following" ? slot.key : series.from;
        if (from && start.slice(0, 10) < from) throw seriesError("start-before-split");
        if (series.before && start.slice(0, 10) >= series.before) throw seriesError("start-before-split");
        const exceptions = scope === "following" ? series.exceptions.filter((item) => item.key >= slot.key) : series.exceptions;
        const originalRule = scope === "following" ? remainingRule(series.rule, slot.rank) : series.rule;
        const sameSchedule = start === (scope === "following" ? parisLocal(slot.start) : series.start) &&
          end === (scope === "following" ? parisLocal(slot.end) : series.end);
        const sameCivil = sameSchedule || (event.allDay && previous.get("allDay") && scope === "following" &&
          start === slot.key && end === parisLocal(slot.end).slice(0, 10));
        if (exceptions.length && (!sameCivil || JSON.stringify(rule) !== JSON.stringify(originalRule))) {
          throw seriesError("series-has-exceptions", 409);
        }
        if (!rule) throw seriesError("invalid-recurrence");
        const fields = seriesFields({
          ...series, start, end, rule, from, exceptions, revision: series.revision + 1,
        });
        if (scope === "following") {
          const next = items.doc();
          truncate();
          tx.create(next, {
            ...values, ...fields, ...stamp,
            createdBy: previous.get("createdBy"), createdAt: previous.get("createdAt"),
          });
          return next.id;
        } else tx.update(ref, { ...values, ...fields, ...stamp });
        return;
      }
      if (rule) values = { ...values, ...seriesFields<StoredEvent>({
        lineage: ref.id, start, end, rule, revision: 1, before: null, from: null, exceptions: [],
      }) };
    }
    const update = { ...values, updatedAt: FieldValue.serverTimestamp() };
    if (action === "create") {
      tx.create(ref, { ...update, createdBy: actor.uid, createdAt: FieldValue.serverTimestamp() });
      // Serialize the first child creation with a concurrent group deletion.
      tx.update(group, { updatedAt: FieldValue.serverTimestamp() });
    } else tx.update(ref, update);
  });
  return replacementId ?? ref.id;
}
