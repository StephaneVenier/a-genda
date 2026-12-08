import assert from "node:assert/strict";
import { test } from "node:test";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { copyPairs } from "../src/lib/mealCopy.ts";
import { mealId, mealWeek } from "../src/lib/mealPlanner.ts";
import { copyMeals } from "../src/services/copyMeals.ts";
import { writeMeal } from "../src/services/sharedMeals.ts";
import { writeRecipe } from "../src/services/sharedRecipes.ts";
import { deleteFamilyGroup } from "../src/services/deleteFamilyGroup.ts";
import { administerMember } from "../src/services/groupAdministration.ts";

const position = (date, slot = "lunch") => ({ date, slot });
const one = (from, to) => ({ kind: "meal", from, to });
const week = (from, to) => ({ kind: "week", from, to });

test("meal copy uses civil weeks, preserves weekdays across years and rejects overlapping targets", () => {
  const pairs = copyPairs(week("2026-12-30", "2027-01-05"));
  assert.equal(pairs.length, 14);
  assert.deepEqual(pairs[0], { from: position("2026-12-28"), to: position("2027-01-04") });
  assert.deepEqual(pairs.at(-1), { from: position("2027-01-03", "dinner"), to: position("2027-01-10", "dinner") });
  assert.throws(() => copyPairs(week("2026-12-28", "2027-01-01")), /same-destination/);
  assert.throws(() => copyPairs(one(position("2026-12-28"), position("2026-12-28"))), /same-destination/);
  assert.throws(() => copyPairs(one(position("2026-12-28"), position("2026-02-29"))), /invalid-fields/);
  assert.equal(copyPairs(one(position("2028-02-29"), position("2028-02-29", "dinner"))).length, 1);
});

test("copy preserves historical recipes, skips occupied slots and rejects stale previews atomically", async () => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? "", /^(localhost|127\.0\.0\.1):\d+$/);
  const app = initializeApp({ projectId: "demo-agenda-groups" }, "copy-meals");
  const db = getFirestore(app);
  const group = "CopyMeals00000000001", other = "CopyMeals00000000002", solo = "CopyMeals00000000003";
  const owner = { uid: "copy-owner", email_verified: true };
  const member = { uid: "copy-member", email_verified: true };
  const outsider = { uid: "copy-outsider", email_verified: true };
  const root = (id = group) => db.doc(`groups/${id}`);
  const ref = (pos, id = group) => root(id).collection("meals").doc(mealId(pos.date, pos.slot));
  const create = (pos, data = {}, actor = owner, id = group) => writeMeal(db, actor, id,
    { action: "create", id: mealId(pos.date, pos.slot), ...pos, title: "Repas libre", notes: "", servings: null, ...data });
  const preview = (target, actor = member, id = group) => copyMeals(db, actor, id, { action: "preview", target });
  const confirm = (target, fingerprint, actor = member, id = group) => copyMeals(db, actor, id, { action: "copy", target, fingerprint });
  const dish = { name: "Riz sauté", kind: "dish", description: "", category: null, portions: 4, prepMinutes: null,
    cookMinutes: null, notes: "", instructions: "", ingredients: [] };
  try {
    for (const [id, person] of [[group, owner], [other, outsider], [solo, owner]]) {
      await root(id).set({ name: "Menus", ownerId: person.uid });
      await root(id).collection("members").doc(person.uid).set({ uid: person.uid, role: "owner" });
      await db.doc(`users/${person.uid}/memberships/${id}`).set({ groupId: id });
    }
    await root().collection("members").doc(member.uid).set({ uid: member.uid, role: "member" });
    await db.doc(`users/${member.uid}/memberships/${group}`).set({ groupId: group });
    const linked = position("2026-12-28");
    const free = position("2026-12-30", "dinner");
    const recipeId = await writeRecipe(db, owner, group, { action: "create", recipe: dish });
    const recipe = root().collection("recipes").doc(recipeId);
    await create(linked, { title: dish.name, notes: "À réchauffer", servings: 2, recipeId });
    await create(free);
    const original = (await ref(linked).get()).data();
    assert.equal(original.recipe.name, dish.name);
    for (const [index, command] of [null, { action: "update", recipe: { ...dish, name: "Nouveau nom" } }, { action: "archive", archived: true }].entries()) {
      if (command) await writeRecipe(db, owner, group, { ...command, id: recipeId, revision: (await recipe.get()).get("revision") });
      const dest = position("2027-02-0" + (index + 1), "dinner");
      const target = one(linked, dest);
      const plan = await preview(target);
      assert.deepEqual(plan.meal.recipe, original.recipe);
      assert.deepEqual(await confirm(target, plan.fingerprint), { copied: 1, skipped: 0 });
      const copied = (await ref(dest).get()).data();
      assert.deepEqual(copied.recipe, original.recipe);
      assert.equal(copied.title, dish.name);
      assert.equal(copied.notes, "À réchauffer");
      assert.equal(copied.servings, 2);
      assert.notEqual(copied.revision, original.revision);
      assert.equal(copied.createdBy, member.uid);
      assert.equal(copied.updatedBy, member.uid);
      assert(copied.createdAt.isEqual(copied.updatedAt));
      const occupied = await preview(target);
      assert.deepEqual(occupied.conflicts, [dest]);
      await assert.rejects(confirm(target, occupied.fingerprint), { code: "slot-occupied" });
    }
    const singleFree = one(free, position("2027-03-01"));
    await confirm(singleFree, (await preview(singleFree)).fingerprint);
    const freeCopy = (await ref(singleFree.to).get()).data();
    assert.equal(freeCopy.recipe, null);
    assert.equal(freeCopy.servings, null);
    assert.equal(freeCopy.notes, "");
    await assert.rejects(preview(one(free, free)), { code: "same-destination" });
    await assert.rejects(preview(one(free, position("2027-02-29"))), { code: "invalid-fields" });
    await assert.rejects(preview(one(free, position("2027-02-28", "snack"))), { code: "invalid-fields" });
    await assert.rejects(preview(singleFree, outsider), { code: "forbidden" });
    await assert.rejects(preview(singleFree, { ...member, email_verified: false }), { code: "forbidden" });
    const isolated = await preview(singleFree, outsider, other);
    assert.equal(isolated.total, 0);
    await assert.rejects(confirm(singleFree, isolated.fingerprint, owner), { code: "copy-changed" });

    const next = week("2026-12-28", "2027-01-05");
    const before = await preview(next);
    assert.equal(before.available, 2);
    const occupied = position("2027-01-06", "dinner");
    await create(occupied, { title: "À conserver" });
    await create(position("2027-01-05"), { title: "Sans équivalent à la source" });
    await assert.rejects(confirm(next, before.fingerprint), { code: "copy-changed" });
    assert.equal((await ref(position("2027-01-04")).get()).exists, false);
    const fresh = await preview(next);
    assert.equal(fresh.available, 1);
    assert.deepEqual(fresh.conflicts, [occupied]);
    assert.deepEqual(await confirm(next, fresh.fingerprint), { copied: 1, skipped: 1 });
    assert.equal((await ref(occupied).get()).get("title"), "À conserver");
    assert.equal((await ref(position("2027-01-05")).get()).get("title"), "Sans équivalent à la source");
    const full = mealWeek("2027-04-05");
    for (const day of full.days) for (const slot of ["lunch", "dinner"]) await create(position(day, slot));
    const duplicate = week(full.start, "2027-04-12");
    const fullPreview = await preview(duplicate);
    assert.equal(fullPreview.available, 14);
    const simultaneous = await Promise.allSettled([confirm(duplicate, fullPreview.fingerprint), confirm(duplicate, fullPreview.fingerprint)]);
    assert.deepEqual(simultaneous.find((item) => item.status === "fulfilled").value, { copied: 14, skipped: 0 });
    assert.equal(simultaneous.find((item) => item.status === "rejected").reason.code, "copy-changed");
    const empty = week("2027-08-02", "2027-08-09");
    assert.deepEqual(await confirm(empty, (await preview(empty)).fingerprint), { copied: 0, skipped: 0 });
    const stale = one(free, position("2027-08-09"));
    const stalePreview = await preview(stale);
    const freeRevision = (await ref(free).get()).get("revision");
    await writeMeal(db, owner, group, { ...free, id: mealId(free.date, free.slot), action: "update", revision: freeRevision, title: "Nouveau", notes: "", servings: null });
    await assert.rejects(confirm(stale, stalePreview.fingerprint), { code: "copy-changed" });
    const stillValid = await preview(stale);
    await administerMember(db, member, group, "leave", member.uid);
    await assert.rejects(confirm(stale, stillValid.fingerprint), { code: "forbidden" });
    const soloTarget = one(position("2027-08-01"), position("2027-08-02"));
    await create(soloTarget.from, {}, owner, solo);
    const plan = await preview(soloTarget, owner, solo);
    const race = await Promise.allSettled([confirm(soloTarget, plan.fingerprint, owner, solo), deleteFamilyGroup(db, owner, solo, "Menus")]);
    assert.deepEqual(race[0].value, { copied: 1, skipped: 0 });
    assert.equal(race[1].reason.code, "group-has-data");
    assert((await root(solo).get()).exists);
  } finally { await db.terminate(); await deleteApp(app); }
});
