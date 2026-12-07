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
