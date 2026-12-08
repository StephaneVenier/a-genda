import assert from "node:assert/strict";
import { test } from "node:test";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { ingredientToShoppingUnit, proposedQuantity } from "../src/lib/menuShopping.ts";
import { importMenuShopping } from "../src/services/menuShopping.ts";
import { writeMeal } from "../src/services/sharedMeals.ts";
import { writeRecipe } from "../src/services/sharedRecipes.ts";
import { writeShopping } from "../src/services/sharedShopping.ts";
import { deleteFamilyGroup } from "../src/services/deleteFamilyGroup.ts";
import { administerMember } from "../src/services/groupAdministration.ts";

test("menu quantities scale without rounding, preserve missing quantities and flag limits", () => {
  assert.deepEqual(proposedQuantity(400, 6, 4), { quantity: 600, needsReference: false, invalid: false });
  assert.deepEqual(proposedQuantity(1, 1, 3), { quantity: 1 / 3, needsReference: false, invalid: false });
  assert.equal(proposedQuantity(4, null, 2).needsReference, true);
  assert.equal(proposedQuantity(4, 2, null).needsReference, true);
  assert.deepEqual(proposedQuantity(null, null, null), { quantity: null, needsReference: false, invalid: false });
  assert.equal(proposedQuantity(100000, 99, 1).invalid, true);
  assert.equal(proposedQuantity(0.001, 1, 99).invalid, true);
  assert.equal(ingredientToShoppingUnit.tsp, "tsp");
});

test("menu import validates sources in transaction, preserves purchases and records an idempotent result", async () => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? "", /^(localhost|127\.0\.0\.1):\d+$/);
  const app = initializeApp({ projectId: "demo-agenda-groups" }, "menu-shopping");
  const db = getFirestore(app);
  const group = "MenuShop000000000001", other = "MenuShop000000000002";
  const owner = { uid: "menu-shop-owner", email_verified: true };
  const member = { uid: "menu-shop-member", email_verified: true };
  const outsider = { uid: "menu-shop-outsider", email_verified: true };
  const root = db.doc(`groups/${group}`);
  const items = root.collection("shoppingItems");
  const recipe = { name: "Pâtes", kind: "recipe", description: "", category: null, portions: 4, prepMinutes: null, cookMinutes: null,
    notes: "", ingredients: [{ name: "Pâtes", quantity: 400, unit: "g" }, { name: "Sel", quantity: null, unit: null },
      { name: "Tomates", quantity: 2, unit: null }], instructions: "" };
  const date = "2026-12-07";
  const run = (command, actor = member, target = group) => importMenuShopping(db, actor, target, command);
  const preview = (value = date) => run({ action: "menu-preview", date: value });
  const choice = (item, overrides = {}) => ({ id: item.id, quantity: item.quantity, category: item.category, unit: item.unit,
    useCurrent: false, useReference: false, ...overrides });
  const command = (plan, selection) => ({ action: "menu-confirm", date, requestId: plan.requestId, fingerprint: plan.fingerprint, selection });
  const createMeal = (day, slot, title, recipeId, servings) => writeMeal(db, owner, group, {
    action: "create", id: day + "_" + slot, date: day, slot, title, recipeId, servings, notes: "",
  });
  try {
    for (const [id, person] of [[group, owner], [other, outsider]]) {
      const target = db.doc(`groups/${id}`);
      await target.set({ name: "Menus", ownerId: person.uid });
      await target.collection("members").doc(person.uid).set({ uid: person.uid, role: "owner" });
      await db.doc(`users/${person.uid}/memberships/${id}`).set({ groupId: id });
    }
    await root.collection("members").doc(member.uid).set({ uid: member.uid, role: "member" });
    await db.doc(`users/${member.uid}/memberships/${group}`).set({ groupId: group });
    assert.equal((await preview()).meals, 0);
    await assert.rejects(run({ action: "menu-preview", date }, outsider), { code: "forbidden" });
    await assert.rejects(run({ action: "menu-preview", date }, { ...member, email_verified: false }), { code: "forbidden" });
    assert.equal((await run({ action: "menu-preview", date }, outsider, other)).meals, 0);
    const addRecipe = (value) => writeRecipe(db, owner, group, { action: "create", recipe: value });
    const id = await addRecipe(recipe);
    const dish = await addRecipe({ ...recipe, name: "Cantine", kind: "dish", ingredients: [] });
    const missingPortions = await addRecipe({ ...recipe, name: "Plat B", portions: null });
    const missing = await addRecipe({ ...recipe, name: "Plat C" });
    await createMeal(date, "lunch", "Pâtes", id, 6);
    await createMeal(date, "dinner", "Restes", null, null);
    await createMeal("2026-12-08", "lunch", "Cantine", dish, null);
    await createMeal("2026-12-08", "dinner", "Plat B", missingPortions, 2);
    await createMeal("2026-12-09", "lunch", "Plat C", missing, null);
    const missingRef = root.collection("recipes").doc(missing);
    assert((await preview()).origins.find((origin) => origin.title === "Plat C").ingredients[0].needsReference);
    await missingRef.delete();
    const manual = await writeShopping(db, owner, group, { action: "create", details: { name: "Pates" } });
    await writeShopping(db, owner, group, { action: "status", id: manual.id, purchased: true });
    const plan = await preview();
    assert.equal(plan.meals, 5);
    assert.equal(plan.usable, 2);
    assert.equal(plan.ignored, 2);
    assert.equal(plan.review, 2);
    const first = plan.origins.find((origin) => origin.title === "Pâtes");
    const needsRef = plan.origins.find((origin) => origin.title === "Plat B").ingredients[0];
    assert.equal(first.ingredients[0].quantity, 600);
    assert(first.ingredients[0].duplicate);
    assert.deepEqual(plan.existing, [{ name: "Pates", quantity: null, unit: null, purchased: true }]);
    assert.equal(first.ingredients[1].quantity, null);
    assert.equal(first.ingredients[2].unit, null);
    assert.equal(plan.origins.find((origin) => origin.title === "Plat C").issue, "missing");
    await assert.rejects(run(command(plan, [choice(needsRef)])), { code: "invalid-fields" });
    const selected = [choice(first.ingredients[0], { quantity: 500.125, unit: "pack", category: "savory" })];
    const confirm = command(plan, selected);
    assert.deepEqual(await Promise.all([run(confirm), run(confirm)]), [{ added: 1 }, { added: 1 }]);
    assert.equal((await items.get()).size, 2);
    assert.equal((await items.doc(manual.id).get()).get("purchased"), true);
    const added = (await items.where("source", "==", "menu").get()).docs[0].data();
    assert.equal(added.purchased, false);
    assert.equal(added.category, "savory");
    assert.equal(added.unit, "pack");
    assert.deepEqual(added.provenance, { week: date, mealId: date + "_lunch", recipeId: id,
      recipeRevision: (await root.collection("recipes").doc(id).get()).get("revision"), mealTitle: "Pâtes", quantity: 500.125 });
    await assert.rejects(run(command(plan, [choice(first.ingredients[1])])), { code: "menu-already-confirmed" });
    const stale = await preview();
    const recipeRef = root.collection("recipes").doc(id);
    const update = (value) => writeRecipe(db, owner, group, { id, revision: value.revision, ...value.command });
    await update({ revision: (await recipeRef.get()).get("revision"), command: { action: "update", recipe: { ...recipe, name: "Pâtes maison" } } });
    await assert.rejects(run(command(stale, selected)), { code: "menu-changed" });
    const renamed = await preview();
    const renamedOrigin = renamed.origins.find((origin) => origin.id === first.id);
    assert(renamedOrigin.versionChanged);
    assert.equal(renamedOrigin.recipeName, "Pâtes maison");
    assert.equal(renamedOrigin.title, "Pâtes");
    await assert.rejects(run(command(renamed, selected)), { code: "invalid-fields" });
    const change = update({ revision: (await recipeRef.get()).get("revision"), command: { action: "archive", archived: true } });
    const concurrent = await Promise.allSettled([change, run(command(renamed, [choice(renamedOrigin.ingredients[1], { useCurrent: true })]))]);
    assert.equal(concurrent[0].status, "fulfilled");
    if (concurrent[1].status === "rejected") assert.equal(concurrent[1].reason.code, "menu-changed");
    const archived = await preview();
    const archivedOrigin = archived.origins.find((origin) => origin.id === first.id);
    assert(archivedOrigin.archived);
    await assert.rejects(run(command(archived, [choice(archivedOrigin.ingredients[0])])), { code: "invalid-fields" });
    const archiveConfirm = command(archived, [choice(archivedOrigin.ingredients[0], { useCurrent: true })]);
    assert.deepEqual(await run(archiveConfirm), { added: 1 });
    const changedMealPreview = await preview();
    const mealRef = root.collection("meals").doc(date + "_lunch");
    const mealRevision = (await mealRef.get()).get("revision");
    await writeMeal(db, owner, group, { action: "update", id: mealRef.id, date, slot: "lunch", title: "Pâtes",
      revision: mealRevision, notes: "Nouvelle note", servings: 6 });
    await assert.rejects(run(command(changedMealPreview, [choice(archivedOrigin.ingredients[0], { useCurrent: true })])), { code: "menu-changed" });
    const batch = db.batch();
    const remaining = 199 - (await items.get()).size;
    for (let i = 0; i < remaining; i++) batch.create(items.doc(), { name: "Capacité" });
    await batch.commit();
    const mergePlan = await preview();
    const merge = { ...command(mergePlan, [
      choice(archivedOrigin.ingredients[0], { useCurrent: true, quantity: 500, unit: "g", category: "savory" }),
      choice(needsRef, { useReference: true, quantity: 0.5, unit: "kg", category: "savory" }),
    ]), consolidate: true };
    assert.equal(mergePlan.capacity, 1);
    await assert.rejects(run({ ...merge, selection: [merge.selection[0], { ...merge.selection[1], category: "other" }] }), { code: "shopping-limit" });
    assert.deepEqual(await Promise.all([run(merge), run(merge)]), [{ added: 1 }, { added: 1 }]);
    const merged = (await items.where("source", "==", "menu").get()).docs.map((item) => item.data())
      .find((item) => item.provenance.contributions);
    assert.equal(merged.quantity, 1);
    assert.equal(merged.unit, "kg");
    assert.equal(merged.category, "savory");
    assert.equal(merged.provenance.week, date);
    assert.deepEqual(merged.provenance.contributions.map(({ mealId, quantity, unit }) => [mealId, quantity, unit]),
      [[date + "_lunch", 500, "g"], ["2026-12-08_dinner", 0.5, "kg"]]);
    assert(merged.provenance.contributions.every((item) => item.recipeId && item.recipeRevision && item.ingredientIndex === 0));
    assert.equal((await items.doc(manual.id).get()).get("purchased"), true);
    const full = await preview();
    assert.equal(full.capacity, 0);
    await assert.rejects(run(command(full, [choice(needsRef, { useReference: true })])), { code: "shopping-limit" });
    assert.deepEqual(await run(archiveConfirm), { added: 1 });
    assert.equal((await items.get()).size, 200);
    await administerMember(db, member, group, "leave", member.uid);
    await assert.rejects(run(archiveConfirm), { code: "forbidden" });
    await assert.rejects(deleteFamilyGroup(db, owner, group, "Menus"), { code: "group-has-data" });
    const empty = await run({ action: "menu-preview", date }, outsider, other);
    await deleteFamilyGroup(db, outsider, other, "Menus");
    await assert.rejects(run(command(empty, selected), outsider, other), { code: "forbidden" });
  } finally { await db.terminate(); await deleteApp(app); }
});
