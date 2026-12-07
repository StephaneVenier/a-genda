import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { assertFails, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDocsFromServer, setDoc } from "firebase/firestore";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { mealId, mealWeek } from "../src/lib/mealPlanner.ts";
import { watchGroupCollection } from "../src/services/groupSnapshots.ts";
import { mealWeekQuery } from "../src/services/mealSnapshots.ts";
import { writeMeal } from "../src/services/sharedMeals.ts";
import { deleteFamilyGroup } from "../src/services/deleteFamilyGroup.ts";
import { administerMember } from "../src/services/groupAdministration.ts";

test("shared meal week uses real listeners and protects concurrent slots, metadata and group boundaries", async () => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? "", /^(localhost|127\.0\.0\.1):\d+$/);
  const projectId = "demo-agenda-groups";
  const env = await initializeTestEnvironment({ projectId, firestore: {
    rules: await readFile(new URL("../firestore.rules", import.meta.url), "utf8"),
  } });
  const app = initializeApp({ projectId }, "meals-test");
  const db = getFirestore(app);
  const first = "MealGroup00000000001", other = "MealGroup00000000002", race = "MealGroup00000000003";
  const owner = { uid: "meal-owner", email_verified: true };
  const member = { uid: "meal-member", email_verified: true };
  const outsider = { uid: "meal-outsider", email_verified: true };
  const unverified = { ...member, email_verified: false };
  const client = (actor) => env.authenticatedContext(actor.uid, { email_verified: actor.email_verified }).firestore();
  const listenerClient = client(member);
  const week = mealWeek("2026-12-07");
  const request = (firestore, group) => mealWeekQuery(firestore, group, week.start, week.end);
  const values = (slot, date = "2026-12-07") => ({ action: "create", id: mealId(date, slot), date, slot, title: " Repas ", servings: null, notes: "" });
  const lunch = values("lunch"), dinner = values("dinner");
  const write = (actor, value, group = first) => writeMeal(db, actor, group, value);
  const path = (group, id) => db.doc(`groups/${group}/meals/${id}`);
  const stops = [];
  function observe(group) {
    const snapshots = [];
    let error;
    const stop = watchGroupCollection(request(listenerClient, group), (snapshot) => snapshots.push(snapshot.docs.map((meal) => meal.data())),
      (failure) => { error = failure; });
    stops.push(stop);
    return { snapshots, stop, get error() { return error; } };
  }
  async function waitFor(condition) {
    const deadline = Date.now() + 7000;
    while (!condition()) {
      if (Date.now() > deadline) assert.fail("Snapshot not received");
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
  }
  try {
    for (const group of [first, other, race]) {
      await db.doc(`groups/${group}`).set({ name: "Menus", ownerId: owner.uid });
      for (const actor of group === race ? [owner] : [owner, member]) {
        await db.doc(`groups/${group}/members/${actor.uid}`).set({ uid: actor.uid, role: actor === owner ? "owner" : "member" });
        await db.doc(`users/${actor.uid}/memberships/${group}`).set({ groupId: group });
      }
    }
    await assertFails(getDocsFromServer(request(client(outsider), first)));
    await assertFails(getDocsFromServer(request(client(unverified), first)));
    await assertFails(getDocsFromServer(collection(listenerClient, "groups", first, "meals")));
    await assertFails(setDoc(doc(listenerClient, "groups", first, "meals", lunch.id), lunch));
    await assert.rejects(write(outsider, lunch), { code: "forbidden" });
    await assert.rejects(write(unverified, lunch), { code: "forbidden" });
    for (const wrong of [
      { ...lunch, createdBy: owner.uid }, { ...lunch, id: dinner.id }, { ...lunch, slot: "snack" },
      values("lunch", "2026-02-29"), { ...lunch, servings: 0 }, { ...lunch, servings: 1.5 }, { ...lunch, servings: 100 },
      { ...lunch, servings: "2" }, { ...lunch, title: " " }, { ...lunch, title: "x".repeat(121) },
      { ...lunch, notes: "x".repeat(1001) }, { ...lunch, revision: "client-revision" },
    ]) await assert.rejects(write(owner, wrong), { code: "invalid-fields" });
    const original = observe(first);
    await waitFor(() => original.snapshots.length > 0);
    assert.deepEqual(original.snapshots.at(-1), []);
    const result = await Promise.allSettled([write(owner, lunch), write(member, { ...lunch, title: "Concurrent" })]);
    assert.equal(result.filter(({ status }) => status === "fulfilled").length, 1);
    assert.equal(result.find(({ status }) => status === "rejected").reason.code, "slot-occupied");
    const initial = (await path(first, lunch.id).get()).data();
    assert.equal(initial.servings, null);
    await write(member, { ...dinner, servings: 4, title: "Soupe" });
    await write(member, values("lunch", "2026-12-14"));
    await write(member, values("dinner", "2028-02-29"));
    await waitFor(() => original.snapshots.at(-1)?.length === 2);
    await write(member, { ...lunch, action: "update", revision: initial.revision, title: "Riz" });
    await waitFor(() => original.snapshots.at(-1)?.some(({ title }) => title === "Riz"));
    const updated = (await path(first, lunch.id).get()).data();
    assert.equal(updated.createdBy, initial.createdBy);
    assert(updated.createdAt.isEqual(initial.createdAt));
    assert.equal(updated.updatedBy, member.uid);
    const remove = (revision) => ({ action: "delete", id: lunch.id, date: lunch.date, slot: lunch.slot, revision });
    await assert.rejects(write(member, remove(initial.revision)), { code: "meal-changed" });
    await write(member, remove(updated.revision));
    await waitFor(() => original.snapshots.at(-1)?.length === 1);
    original.stop();
    const switched = observe(other);
    await waitFor(() => switched.snapshots.length > 0);
    assert.deepEqual(switched.snapshots.at(-1), []);
    await write(member, { ...lunch, title: "Autre groupe" }, other);
    await waitFor(() => switched.snapshots.at(-1)?.[0]?.title === "Autre groupe");
    assert(!original.snapshots.some((items) => items.some(({ title }) => title === "Autre groupe")));
    await administerMember(db, member, other, "leave", member.uid);
    await assertFails(getDocsFromServer(request(client(member), other)));
    // A server-side change forces a new watch evaluation on the former member.
    await write(owner, dinner, other);
    await waitFor(() => switched.error);
    assert.equal(switched.error.code, "permission-denied");
    await assert.rejects(write(member, dinner, other), { code: "forbidden" });
    await assert.rejects(deleteFamilyGroup(db, owner, first, "Menus"), { code: "group-has-data" });
    const competing = await Promise.allSettled([write(owner, lunch, race), deleteFamilyGroup(db, owner, race, "Menus")]);
    assert.equal(competing.filter(({ status }) => status === "fulfilled").length, 1);
    assert.equal((await path(race, lunch.id).get()).exists, (await db.doc(`groups/${race}`).get()).exists);
  } finally { stops.forEach((stop) => stop()); await env.cleanup(); await db.terminate(); await deleteApp(app); }
});
