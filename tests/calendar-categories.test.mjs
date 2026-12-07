import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { assertFails, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, deleteDoc, doc, getDocsFromServer, setDoc, Timestamp } from "firebase/firestore";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { parisInstant } from "../src/lib/calendarModel.ts";
import { expandEvents } from "../src/lib/recurrence.ts";
import { emptyFilters, filterEvents } from "../src/lib/calendarFilters.ts";
import { writeCalendar } from "../src/services/sharedCalendar.ts";
import { deleteFamilyGroup } from "../src/services/deleteFamilyGroup.ts";

test("custom categories preserve snapshots across archive, edit, exceptions and split", async () => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? "", /^(localhost|127\.0\.0\.1):\d+$/);
  const projectId = "demo-agenda-groups";
  const env = await initializeTestEnvironment({ projectId, firestore: {
    rules: await readFile(new URL("../firestore.rules", import.meta.url), "utf8"),
  } });
  const app = initializeApp({ projectId }, "category-test");
  const db = getFirestore(app);
  const group = "Calendar000000000034", other = "Calendar000000000035";
  const root = db.doc(`groups/${group}`);
  const actor = (uid, email_verified = true) => ({ uid, email_verified });
  const owner = actor("cat-owner"), admin = actor("cat-admin"), member = actor("cat-member"), outsider = actor("cat-outsider");
  const client = ({ uid, email_verified }) => env.authenticatedContext(uid, { email_verified }).firestore();
  const cats = (actor) => collection(client(actor), "groups", group, "calendarCategories");
  const write = (actor, resource, action, id, data, target = group) => writeCalendar(db, actor, target, resource, action, id, data);
  const category = { name: "Atelier", color: "pink", archived: false };
  const event = { title: "Sortie", location: "", description: "", category: "family", allDay: true,
    start: "2026-03-16", end: "2026-03-17", attribution: "group", people: [] };
  const rule = { version: 1, frequency: "daily", interval: 1, days: [], end: { type: "count", count: 4 } };
  const ref = (id) => root.collection("events").doc(id);
  try {
    await root.set({ name: "Agenda", ownerId: owner.uid });
    await db.doc(`groups/${other}`).set({ name: "Autre", ownerId: outsider.uid });
    for (const [person, role, target] of [[owner, "owner", group], [admin, "admin", group], [member, "member", group], [outsider, "owner", other]]) {
      await db.doc(`groups/${target}/members/${person.uid}`).set({ uid: person.uid, role });
      await db.doc(`users/${person.uid}/memberships/${target}`).set({ groupId: target });
    }
    const create = (user, fields = category, target) => write(user, "calendarCategories", "create", null, fields, target);
    await assert.rejects(create(member), { code: "forbidden" });
    await assert.rejects(create(owner, { ...category, color: "red" }), { code: "invalid-category" });
    await assert.rejects(create(owner, { ...category, name: "A\u0000B" }), { code: "invalid-category" });
    const id = await create(admin);
    const alien = await create(outsider, category, other);
    await assert.rejects(deleteFamilyGroup(db, outsider, other, "Autre"), { code: "group-has-data" });
    const update = (user, changes) => write(user, "calendarCategories", "update", id, { ...category, ...changes });
    await assert.rejects(update(member, { name: "Modifié" }), { code: "forbidden" });
    await assert.rejects(write(owner, "calendarCategories", "delete", id, {}), { code: "forbidden" });
    await assert.rejects(write(owner, "calendarCategories", "update", "family", category), { code: "invalid-category" });
    assert.equal((await getDocsFromServer(cats(member))).size, 1);
    await assertFails(getDocsFromServer(cats(outsider)));
    await assertFails(getDocsFromServer(cats(actor(owner.uid, false))));
    await assertFails(setDoc(doc(cats(owner), id), category));
    await assertFails(deleteDoc(doc(cats(admin), id)));
    const add = (data) => write(member, "events", "create", null, data);
    await assert.rejects(add({ ...event, category: "custom:" + alien }), { code: "invalid-category" });
    await assert.rejects(add({ ...event, category: "custom:invalid" }), { code: "invalid-fields" });
    const custom = { ...event, category: "custom:" + id };
    const series = await add({ ...custom, rule, categoryLabel: "forgé", color: "red" });
    const legacy = await add(event);
    assert.equal((await ref(legacy).get()).get("color"), "violet");
    const recorded = (await ref(series).get()).data();
    assert.equal(recorded.categoryLabel, "Atelier");
    assert.equal(recorded.color, "pink");
    await update(owner, { name: "Studio", color: "blue", archived: true });
    await assert.rejects(add(custom), { code: "invalid-category" });
    const edit = (target, values) => write(member, "events", "update", target, values);
    await edit(series, { ...event, category: "sport", scope: "one", occurrence: "2026-03-18", revision: 1 });
    await assert.rejects(edit(series, { ...custom, scope: "one", occurrence: "2026-03-18", revision: 2 }), { code: "invalid-category" });
    await edit(series, { ...custom, title: "Historique", rule, scope: "all", occurrence: "2026-03-16", revision: 2 });
    const next = await edit(series, { ...custom, start: "2026-03-17", end: "2026-03-18",
      rule: { ...rule, end: { type: "count", count: 3 } }, scope: "following", occurrence: "2026-03-17", revision: 3 });
    const docs = (await root.collection("events").get()).docs.map((item) => ({ ...item.data(), id: item.id }));
    const { items, incomplete } = expandEvents(docs, parisInstant("2026-03-16T00:00"), parisInstant("2026-03-20T00:00"), Timestamp.fromMillis);
    assert.equal(incomplete, false);
    const customItems = filterEvents(items, { ...emptyFilters, categories: [custom.category] });
    assert.equal(customItems.length, 3);
    assert(customItems.every((item) => item.categoryLabel === "Atelier" && item.color === "pink"));
    const exception = filterEvents(items, { ...emptyFilters, categories: ["sport"] })[0];
    assert.equal(exception.id, series + ":2026-03-18");
    assert.equal(exception.recurrence.masterId, next);
    await update(admin, { name: "Studio", color: "blue" });
    const fresh = await add(custom);
    assert.equal((await ref(fresh).get()).get("categoryLabel"), "Studio");
    assert.equal((await ref(next).get()).get("categoryLabel"), "Atelier");
    const catalogue = (await getDocsFromServer(cats(member))).docs[0].data();
    assert.equal(catalogue.createdBy, admin.uid);
    assert.equal(catalogue.archived, false);
  } finally { await env.cleanup(); await db.terminate(); await deleteApp(app); }
});
