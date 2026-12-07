import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { initializeTestEnvironment, assertFails } from "@firebase/rules-unit-testing";
import { collection, doc, getDocsFromServer, limit, orderBy, query, setDoc, Timestamp, where } from "firebase/firestore";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { parisInstant } from "../src/lib/calendarModel.ts";
import { eventInput, writeCalendar } from "../src/services/sharedCalendar.ts";
import { deleteFamilyGroup } from "../src/services/deleteFamilyGroup.ts";
import { administerMember } from "../src/services/groupAdministration.ts";
import { expandEvents } from "../src/lib/recurrence.ts";

const event = {
  title: "Sortie", location: "", description: "", category: "family",
  start: "2026-03-28T23:00", end: "2026-03-29T04:00", allDay: false, attribution: "group", people: [],
};
test("Paris dates handle midnight, exclusive civil dates and both DST transitions", () => {
  assert.equal(eventInput(event).endAt.toMillis() - eventInput(event).startAt.toMillis(), 4 * 3600000);
  const allDay = eventInput({ ...event, allDay: true, start: "2026-03-28", end: "2026-03-30" });
  assert.equal(allDay.endAt.toMillis() - allDay.startAt.toMillis(), 47 * 3600000);
  assert.equal(allDay.endDate, "2026-03-30");
  assert.equal(new Date(parisInstant("2026-10-25T02:30")).toISOString(), "2026-10-25T00:30:00.000Z");
  assert.throws(() => parisInstant("2026-03-29T02:30"));
  assert.throws(() => parisInstant("2026-02-30T12:00"));
  assert.throws(() => eventInput({ ...event, end: event.start }), { code: "invalid-date" });
});

test("recurring series are collaborative, atomic and visible through the frontend overlap query", async () => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? "", /^(localhost|127\.0\.0\.1):\d+$/);
  const projectId = "demo-agenda-groups";
  const setup = await initializeTestEnvironment({ projectId, firestore: {
    rules: await readFile(new URL("../firestore.rules", import.meta.url), "utf8"),
  } });
  const app = initializeApp({ projectId }, "recurrence-test");
  const db = getFirestore(app);
  const group = "Calendar000000000033";
  const root = db.doc(`groups/${group}`);
  const owner = { uid: "repeat-owner", email_verified: true };
  const member = { uid: "repeat-member", email_verified: true };
  const outsider = { uid: "repeat-outsider", email_verified: true };
  const base = { ...event, start: "2026-03-16T18:00", end: "2026-03-16T19:00" };
  const rule = { version: 1, frequency: "weekly", interval: 1, days: [0, 3], end: { type: "count", count: 8 } };
  const command = (actor, action, id, data) => writeCalendar(db, actor, group, "events", action, id, data);
  const client = (actor) => setup.authenticatedContext(actor.uid, { email_verified: actor.email_verified }).firestore();
  const memberDb = client(member);
  function window(db, first, last) {
    const start = parisInstant(first + "T00:00"), end = parisInstant(last + "T00:00");
    const request = query(collection(db, "groups", group, "events"), where("endAt", ">", Timestamp.fromMillis(start)),
      where("startAt", "<", Timestamp.fromMillis(end)), orderBy("endAt"), orderBy("startAt"), limit(201));
    return getDocsFromServer(request).then((snapshot) =>
      expandEvents(snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id })), start, end, Timestamp.fromMillis).items);
  }
  const march = () => window(memberDb, "2026-03-01", "2026-04-02");
  try {
    await root.set({ name: "Récurrences", ownerId: owner.uid });
    for (const actor of [owner, member]) {
      await root.collection("members").doc(actor.uid).set({ uid: actor.uid, role: actor === owner ? "owner" : "member" });
      await db.doc(`users/${actor.uid}/memberships/${group}`).set({ groupId: group });
    }
    await assert.rejects(command(outsider, "create", null, { ...base, rule }), { code: "forbidden" });
    await assert.rejects(command({ ...member, email_verified: false }, "create", null, { ...base, rule }), { code: "forbidden" });
    await assert.rejects(command(owner, "create", null, { ...base, rule: { ...rule, interval: 0 } }), { code: "invalid-recurrence" });
    const id = await command(owner, "create", null, { ...base, rule });
    assert.equal((await march()).length, 5);
    await assertFails(window(client(outsider), "2026-03-01", "2026-04-02"));
    await assertFails(window(client({ ...member, email_verified: false }), "2026-03-01", "2026-04-02"));
    await assertFails(setDoc(doc(memberDb, "groups", group, "events", id), { title: "direct" }, { merge: true }));
    await assert.rejects(command(member, "update", id, { ...base, scope: "one", occurrence: "2026-03-17", revision: 1 }), { code: "stale-series" });
    const moved = { ...base, title: "Déplacé", start: "2026-02-05T18:00", end: "2026-02-05T19:00",
      scope: "one", occurrence: "2026-03-26", revision: 1 };
    const concurrent = await Promise.allSettled([command(member, "update", id, moved), command(owner, "update", id, moved)]);
    assert.equal(concurrent.filter(({ status }) => status === "fulfilled").length, 1);
    assert.equal(concurrent.find(({ status }) => status === "rejected")?.reason.code, "stale-series");
    const february = () => window(memberDb, "2026-02-01", "2026-03-01");
    assert.equal((await february())[0].id, id + ":2026-03-26");
    assert.equal((await march()).length, 4);
    await assert.rejects(command(owner, "update", id, { ...base, rule: { ...rule, interval: 2 },
      scope: "all", occurrence: "2026-03-16", revision: 2 }), { code: "series-has-exceptions" });
    await command(owner, "update", id, { ...base, rule, title: "Série modifiée", scope: "all", occurrence: "2026-03-16", revision: 2 });
    assert.equal((await february())[0].title, "Déplacé");
    const next = await command(member, "update", id, { ...base, start: "2026-03-23T18:00", end: "2026-03-23T19:00",
      rule: { ...rule, end: { type: "count", count: 6 } }, title: "Suite", scope: "following", occurrence: "2026-03-23", revision: 3 });
    assert.notEqual(next, id);
    assert.equal((await february())[0].recurrence.masterId, next);
    assert.equal((await february())[0].id, id + ":2026-03-26");
    assert.deepEqual((await march()).map(({ title }) => title), ["Série modifiée", "Série modifiée", "Suite", "Suite"]);
    await command(owner, "delete", next, { scope: "one", occurrence: "2026-03-23", revision: 4 });
    assert.equal((await march()).length, 3);
    await command(owner, "delete", next, { scope: "following", occurrence: "2026-03-30", revision: 5 });
    assert.equal((await march()).length, 2);
    assert.equal((await window(memberDb, "2026-04-01", "2026-04-20")).length, 0);
    await command(owner, "delete", next, { scope: "all", occurrence: "2026-03-26", revision: 6 });
    assert.equal((await february()).length, 0);
    await assert.rejects(deleteFamilyGroup(db, owner, group, "Récurrences"), { code: "group-has-data" });
    await administerMember(db, member, group, "leave", member.uid);
    await assertFails(march());
    await assert.rejects(command(member, "delete", id, { scope: "all", occurrence: "2026-03-16", revision: 4 }), { code: "forbidden" });
    await command(owner, "delete", id, { scope: "all", occurrence: "2026-03-16", revision: 4 });
    assert.equal((await window(client(owner), "2026-03-01", "2026-04-02")).length, 0);
  } finally { await setup.cleanup(); await db.terminate(); await deleteApp(app); }
});

test("shared calendar authorization, CRUD, historical references and overlap", async () => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? "", /^(localhost|127\.0\.0\.1):\d+$/);
  const projectId = "demo-agenda-groups";
  const setup = await initializeTestEnvironment({
    projectId, firestore: { rules: await readFile(new URL("../firestore.rules", import.meta.url), "utf8") },
  });
  const app = initializeApp({ projectId }, "calendar-test");
  const db = getFirestore(app);
  const group = "Calendar000000000001";
  const other = "Calendar000000000002";
  const owner = { uid: "calendar-owner", email_verified: true };
  const member = { uid: "calendar-member", email_verified: true };
  const client = setup.authenticatedContext(member.uid, { email_verified: true }).firestore();
  const root = db.doc(`groups/${group}`);
  const path = (resource) => collection(client, "groups", group, resource);
  const profile = { displayName: "Camille", color: "violet", avatar: "", archived: false };
  const write = (actor, resource, action, id, data, target = group) => writeCalendar(db, actor, target, resource, action, id, data);
  try {
    const seed = db.batch();
    seed.set(root, { name: "Calendrier", ownerId: owner.uid });
    seed.set(db.doc(`groups/${other}`), { name: "Autre", ownerId: owner.uid });
    for (const actor of [owner, member]) {
      seed.set(root.collection("members").doc(actor.uid), { uid: actor.uid, role: actor === owner ? "owner" : "member" });
      seed.set(db.doc(`users/${actor.uid}/memberships/${group}`), { groupId: group });
    }
    seed.set(db.doc(`groups/${other}/members/${owner.uid}`), { uid: owner.uid, role: "owner" });
    await seed.commit();
    const id = await write(owner, "familyProfiles", "create", null, profile);
    const alien = await write(owner, "familyProfiles", "create", null, profile, other);
    await write(owner, "familyProfiles", "update", id, { ...profile, displayName: "Cam" });
    await assert.rejects(write(member, "familyProfiles", "update", id, profile), { code: "forbidden" });
    await assertFails(setDoc(doc(path("familyProfiles"), "direct"), profile));
    const assigned = { ...event, attribution: "people", people: [{ kind: "account", id: member.uid }, { kind: "familyProfile", id }] };
    const item = await write(member, "events", "create", null, assigned);
    const collective = await write(owner, "events", "create", null, { ...event, allDay: true, start: "2026-03-28", end: "2026-03-30" });
    await assert.rejects(write(member, "events", "create", null, { ...assigned, people: [{ kind: "familyProfile", id: alien }] }), { code: "invalid-person" });
    await assert.rejects(write({ ...member, email_verified: false }, "events", "create", null, event), { code: "forbidden" });
    await assertFails(setDoc(doc(path("events"), "direct"), event));
    const outside = setup.authenticatedContext("outside", { email_verified: true }).firestore();
    await assertFails(getDocsFromServer(collection(outside, "groups", group, "familyProfiles")));
    await write(owner, "familyProfiles", "update", id, { ...profile, archived: true });
    await assert.rejects(write(owner, "events", "create", null, assigned), { code: "invalid-person" });
    await administerMember(db, member, group, "leave", member.uid);
    await assertFails(getDocsFromServer(path("familyProfiles")));
    await assert.rejects(write(member, "events", "delete", item, {}), { code: "forbidden" });
    await write(owner, "events", "update", item, { ...assigned, title: "Historique", createdBy: "forged" });
    const snapshot = await root.collection("events").doc(item).get();
    assert.equal(snapshot.get("createdBy"), member.uid);
    assert.equal(snapshot.get("updatedBy"), owner.uid);
    assert.deepEqual(snapshot.get("people"), assigned.people);
    const own = setup.authenticatedContext(owner.uid, { email_verified: true }).firestore();
    const events = collection(own, "groups", group, "events");
    const window = query(events, where("endAt", ">", Timestamp.fromMillis(parisInstant("2026-03-29T00:00"))),
      where("startAt", "<", Timestamp.fromMillis(parisInstant("2026-03-30T00:00"))), orderBy("endAt"), orderBy("startAt"), limit(201));
    assert.equal((await getDocsFromServer(window)).size, 2);
    await assertFails(getDocsFromServer(events));
    await assert.rejects(deleteFamilyGroup(db, owner, group, "Calendrier"), { code: "group-has-data" });
    await write(owner, "events", "delete", item, {});
    await write(owner, "events", "delete", collective, {});
    await assert.rejects(deleteFamilyGroup(db, owner, group, "Calendrier"), { code: "group-has-data" });
  } finally { await setup.cleanup(); await db.terminate(); await deleteApp(app); }
});
