import { FieldValue, Timestamp } from "firebase-admin/firestore";
import type { Firestore } from "firebase-admin/firestore";
import { categories, parisInstant, profileColors, zone } from "../lib/calendarModel.ts";
import type { Category, PersonRef, ProfileColor } from "../lib/calendarModel.ts";
import { GroupDeletionError as CalendarError } from "./deleteFamilyGroup.ts";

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
  if (typeof allDay !== "boolean" || typeof category !== "string" || !Object.hasOwn(categories, category) ||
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
    location: field(data, "location", 160), allDay, category: category as Category,
    color: categories[category as Category][1], attribution, people, startAt, endAt,
    startDate: allDay ? start : null, endDate: allDay ? end : null, timeZone: zone,
  };
}

export async function writeCalendar(
  db: Firestore, actor: { uid: string; email_verified?: boolean }, groupId: string,
  resource: "events" | "familyProfiles", action: "create" | "update" | "delete",
  id: unknown, data: Record<string, unknown>,
) {
  if (!actor.email_verified) throw new CalendarError(403, "forbidden");
  if (!/^[A-Za-z0-9]{20}$/.test(groupId) || !["events", "familyProfiles"].includes(resource) ||
      !["create", "update", "delete"].includes(action) || (action !== "create" && !validId(id))) throw invalid();
  const group = db.collection("groups").doc(groupId);
  const items = group.collection(resource);
  const ref = action === "create" ? items.doc() : items.doc(id as string);
  await db.runTransaction(async (tx) => {
    const [parent, membership, previous] = await Promise.all([
      tx.get(group), tx.get(group.collection("members").doc(actor.uid)), tx.get(ref),
    ]);
    if (!parent.exists || membership.get("uid") !== actor.uid || !["owner", "admin", "member"].includes(membership.get("role"))) {
      throw new CalendarError(403, "forbidden");
    }
    if (resource === "familyProfiles" && (action === "delete" || !["owner", "admin"].includes(membership.get("role")))) {
      throw new CalendarError(403, "forbidden");
    }
    if (action !== "create" && !previous.exists) throw new CalendarError(404, "not-found");
    if (action === "delete") { tx.delete(ref); return; }
    let values;
    if (resource === "familyProfiles") {
      if (!profileColors.includes(data.color as ProfileColor) || typeof data.archived !== "boolean") throw invalid();
      values = { displayName: field(data, "displayName", 80, true), avatar: field(data, "avatar", 12), color: data.color, archived: data.archived };
    } else {
      const event = eventInput(data);
      const historic: PersonRef[] = previous.get("people") ?? [];
      await Promise.all(event.people.map(async ({ kind, id }) => {
        if (historic.some((person) => person.kind === kind && person.id === id)) return;
        const person = await tx.get(group.collection(kind === "account" ? "members" : "familyProfiles").doc(id));
        if (!person.exists || (kind === "familyProfile" && person.get("archived") !== false)) throw invalid("invalid-person");
      }));
      values = { ...event, updatedBy: actor.uid };
    }
    const update = { ...values, updatedAt: FieldValue.serverTimestamp() };
    if (action === "create") {
      tx.create(ref, { ...update, createdBy: actor.uid, createdAt: FieldValue.serverTimestamp() });
      // Serialize the first child creation with a concurrent group deletion.
      tx.update(group, { updatedAt: FieldValue.serverTimestamp() });
    } else tx.update(ref, update);
  });
  return ref.id;
}
