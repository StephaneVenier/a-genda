import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { assertFails, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDocsFromServer, limit, orderBy, query, setDoc } from "firebase/firestore";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { formatQuantity, summarizeShopping } from "../src/lib/shopping.ts";
import { shoppingDetails, writeShopping } from "../src/services/sharedShopping.ts";
import { deleteFamilyGroup } from "../src/services/deleteFamilyGroup.ts";
import { administerMember } from "../src/services/groupAdministration.ts";

test("shopping defaults, units, decimal quantities and statistics", () => {
  assert.deepEqual(shoppingDetails({ name: " lait " }), { name: "lait", quantity: null, unit: null, category: "other", notes: "" });
  assert.equal(shoppingDetails({ name: "Pommes", quantity: 0.1255, unit: "kg" }).quantity, 0.1255);
  assert.equal(formatQuantity(0.1255, "kg"), "0,1255 kg");
  assert.deepEqual(summarizeShopping([{ purchased: false }, { purchased: true }]), { total: 2, purchased: 1, remaining: 1, progress: 50 });
  for (const data of [{ name: "" }, { name: "X", quantity: 0 }, { name: "X", quantity: -3 }, { name: "X", quantity: Infinity },
    { name: "X", quantity: "3" }, { name: "X", unit: "lb" }, { name: "X", category: "invalid" }, { name: "X", purchased: true }]) {
    assert.throws(() => shoppingDetails(data), { code: "invalid-fields" });
  }
});

test("shopping transactions preserve edits, idempotent status and confirmed bulk deletions", async () => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? "", /^(localhost|127\.0\.0\.1):\d+$/);
  const projectId = "demo-agenda-groups";
  const env = await initializeTestEnvironment({ projectId, firestore: {
    rules: await readFile(new URL("../firestore.rules", import.meta.url), "utf8"),
  } });
  const app = initializeApp({ projectId }, "shopping-tests");
  const db = getFirestore(app);
  const group = "Shopping000000000001", other = "Shopping000000000002", race = "Shopping000000000003";
  const owner = { uid: "shop-owner", email_verified: true };
  const member = { uid: "shop-member", email_verified: true };
  const outsider = { uid: "shop-outsider", email_verified: true };
  const unverified = { ...member, email_verified: false };
  const root = (id = group) => db.doc(`groups/${id}`);
  const ref = (id, target = group) => root(target).collection("shoppingItems").doc(id);
  const path = (actor, target = group) => collection(env.authenticatedContext(actor.uid, { email_verified: actor.email_verified }).firestore(), "groups", target, "shoppingItems");
  const list = (actor, target) => getDocsFromServer(query(path(actor, target), orderBy("createdAt"), limit(201)));
  const write = (value, actor = member, target = group) => writeShopping(db, actor, target, value);
  const add = (details, actor, target) => write({ action: "create", details }, actor, target);
  const status = (id, purchased, actor) => write({ action: "status", id, purchased }, actor);
  const preview = (scope) => write({ action: "preview", scope });
  const clear = (scope, fingerprint) => write({ action: "clear", scope, fingerprint });
  try {
    for (const [target, actor] of [[group, owner], [other, outsider], [race, owner]]) {
      await root(target).set({ name: "Courses", ownerId: actor.uid });
      await root(target).collection("members").doc(actor.uid).set({ uid: actor.uid, role: "owner" });
      await db.doc(`users/${actor.uid}/memberships/${target}`).set({ groupId: target });
    }
    await root().collection("members").doc(member.uid).set({ uid: member.uid, role: "member" });
    await db.doc(`users/${member.uid}/memberships/${group}`).set({ groupId: group });
    await assertFails(list(outsider));
    await assertFails(list(unverified));
    await assertFails(getDocsFromServer(path(member)));
    await assertFails(setDoc(doc(path(member), "fake"), { name: "Direct" }));
    await assert.rejects(add({ name: "Refusé" }, unverified), { code: "forbidden" });
    await assert.rejects(add({ name: "Refusé" }, outsider), { code: "forbidden" });
    await assert.rejects(write({ action: "create", id: "fake", details: { name: "X" } }), { code: "invalid-fields" });
    const { id } = await add({ name: "Lait" });
    const { id: apples } = await add({ name: "Pommes", category: "produce", quantity: 1.25, unit: "kg", notes: "Bio" });
    const { id: foreign } = await add({ name: "Ailleurs" }, outsider, other);
    await assert.rejects(status(foreign, true), { code: "item-missing" });
    assert.equal((await list(member)).size, 2);
    const before = (await ref(id).get()).data();
    assert.equal(before.source, "manual");
    const update = (name) => write({ action: "update", id, revision: before.detailsRevision, details: { name } });
    const concurrent = await Promise.allSettled([update("Lait demi-écrémé"), update("Lait entier"), status(id, true), status(id, true, owner)]);
    assert.equal(concurrent.filter(({ status }) => status === "fulfilled").length, 3);
    assert.equal(concurrent.find(({ status }) => status === "rejected").reason.code, "item-changed");
    const checked = (await ref(id).get()).data();
    assert(checked.purchased && checked.purchasedBy && checked.purchasedAt);
    assert.notEqual(checked.name, before.name);
    assert(checked.createdAt.isEqual(before.createdAt));
    await status(id, true);
    assert.equal((await ref(id).get()).get("revision"), checked.revision);
    const stale = await preview("purchased");
    await status(id, false);
    await assert.rejects(clear("purchased", stale.fingerprint), { code: "shopping-changed" });
    assert.equal((await ref(id).get()).get("purchasedBy"), null);
    assert.equal((await ref(id).get()).get("purchasedAt"), null);
    await status(id, true);
    const confirmed = await preview("purchased");
    assert.equal(confirmed.count, 1);
    assert.deepEqual(await clear("purchased", confirmed.fingerprint), { removed: 1 });
    assert((await ref(apples).get()).exists);
    await assert.rejects(write({ action: "delete", id: apples, revision: before.revision }), { code: "item-changed" });
    await write({ action: "delete", id: apples, revision: (await ref(apples).get()).get("revision") });
    await add({ name: "Pâtes" });
    const beforeClear = await preview("all");
    await add({ name: "Café" });
    await assert.rejects(clear("all", beforeClear.fingerprint), { code: "shopping-changed" });
    assert.equal((await list(member)).size, 2);
    await assert.rejects(deleteFamilyGroup(db, owner, group, "Courses"), { code: "group-has-data" });
    const fresh = await preview("all");
    assert.deepEqual(await clear("all", fresh.fingerprint), { removed: 2 });
    assert.equal((await list(member)).size, 0);
    await administerMember(db, member, group, "leave", member.uid);
    await assertFails(list(member));
    await assert.rejects(add({ name: "Refusé" }), { code: "forbidden" });
    const orphanRace = await Promise.allSettled([add({ name: "Pain" }, owner, race), deleteFamilyGroup(db, owner, race, "Courses")]);
    assert.equal(orphanRace.filter(({ status }) => status === "fulfilled").length, 1);
    assert.equal((await root(race).collection("shoppingItems").get()).size, Number((await root(race).get()).exists));
  } finally { await env.cleanup(); await db.terminate(); await deleteApp(app); }
});
