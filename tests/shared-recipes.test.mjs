import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { assertFails, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDocsFromServer, limit, orderBy, query, setDoc } from "firebase/firestore";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { recipeInput, writeRecipe } from "../src/services/sharedRecipes.ts";
import { searchName } from "../src/lib/recipes.ts";
import { writeMeal } from "../src/services/sharedMeals.ts";
import { deleteFamilyGroup } from "../src/services/deleteFamilyGroup.ts";
import { administerMember } from "../src/services/groupAdministration.ts";

const dish = { name: "Crêpes", kind: "dish", description: "", category: null, portions: null,
  prepMinutes: null, cookMinutes: null, notes: "", ingredients: [], instructions: "" };
const detailed = { ...dish, kind: "recipe", portions: 4, category: "dessert", instructions: "Mélanger",
  ingredients: [{ name: "Farine", quantity: 0.1255, unit: "kg" }, { name: "Sel", quantity: null, unit: null }] };

test("recipe validation keeps ingredient order and precise quantities, and accepts simple dishes", () => {
  assert.deepEqual(recipeInput(dish), dish);
  assert.deepEqual(recipeInput(detailed), detailed);
  assert.equal(searchName("  CRÊPES "), "crepes");
  for (const bad of [{ ...dish, name: " " }, { ...dish, createdBy: "fake" }, { ...dish, portions: 0 },
    { ...dish, ingredients: detailed.ingredients }, { ...detailed, ingredients: [{ name: "Sel", quantity: 1, unit: "pinch" }] },
    { ...detailed, ingredients: [{ name: "Sel", quantity: 0.0001, unit: null }] },
    { ...detailed, ingredients: Array(41).fill(detailed.ingredients[0]) }]) {
    assert.throws(() => recipeInput(bad), { code: "invalid-fields" });
  }
});

test("shared recipe permissions, concurrency, archive and historical meal references", async () => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? "", /^(localhost|127\.0\.0\.1):\d+$/);
  const projectId = "demo-agenda-groups";
  const env = await initializeTestEnvironment({ projectId, firestore: {
    rules: await readFile(new URL("../firestore.rules", import.meta.url), "utf8"),
  } });
  const app = initializeApp({ projectId }, "recipe-test");
  const db = getFirestore(app);
  const group = "RecipeGroup000000001", other = "RecipeGroup000000002", race = "RecipeGroup000000003";
  const owner = { uid: "recipe-owner", email_verified: true };
  const member = { uid: "recipe-member", email_verified: true };
  const outsider = { uid: "recipe-other", email_verified: true };
  const client = (actor) => env.authenticatedContext(actor.uid, { email_verified: actor.email_verified }).firestore();
  const path = (actor) => collection(client(actor), "groups", group, "recipes");
  const listing = (actor) => getDocsFromServer(query(path(actor), orderBy("name"), limit(201)));
  const add = (actor, recipe, target = group) => writeRecipe(db, actor, target, { action: "create", recipe });
  const recipe = (id) => db.doc(`groups/${group}/recipes/${id}`).get();
  const date = "2026-12-07";
  const meal = { action: "create", date, slot: "lunch", id: date + "_lunch", title: dish.name, servings: 2, notes: "" };
  const mealRef = db.doc(`groups/${group}/meals/${meal.id}`);
  const write = (value) => writeMeal(db, member, group, value);
  try {
    for (const [id, person] of [[group, owner], [other, outsider], [race, owner]]) {
      await db.doc(`groups/${id}`).set({ ownerId: person.uid, name: "Recettes" });
      await db.doc(`groups/${id}/members/${person.uid}`).set({ uid: person.uid, role: "owner" });
      await db.doc(`users/${person.uid}/memberships/${id}`).set({ groupId: id });
    }
    await db.doc(`groups/${group}/members/${member.uid}`).set({ uid: member.uid, role: "member" });
    await db.doc(`users/${member.uid}/memberships/${group}`).set({ groupId: group });
    const simpleId = await add(member, dish);
    const id = await add(member, detailed);
    const foreign = await add(outsider, dish, other);
    assert.equal((await listing(member)).size, 2);
    await assertFails(listing(outsider));
    await assertFails(listing({ ...member, email_verified: false }));
    await assertFails(getDocsFromServer(path(member)));
    await assertFails(setDoc(doc(path(member), id), detailed));
    await assert.rejects(add(outsider, dish), { code: "forbidden" });
    await assert.rejects(add({ ...member, email_verified: false }, dish), { code: "forbidden" });
    for (const recipeId of [foreign, "Nonexistent000000001"]) await assert.rejects(write({ ...meal, recipeId }), { code: "invalid-recipe" });
    await assert.rejects(write({ ...meal, recipeId: id, title: "Faux nom" }), { code: "recipe-name-changed" });
    await write({ ...meal, recipeId: id });
    const legacy = { ...meal, id: date + "_dinner", slot: "dinner", title: "Restes" };
    const oldRef = db.doc(`groups/${group}/meals/${legacy.id}`);
    await oldRef.set({ title: "Restes", date, slot: "dinner", revision: "a".repeat(36), createdBy: owner.uid });
    await write({ ...legacy, action: "update", revision: "a".repeat(36) });
    assert.equal((await oldRef.get()).get("recipe"), null);
    const before = (await recipe(id)).data();
    const edit = (name) => writeRecipe(db, member, group, { action: "update", id, revision: before.revision, recipe: { ...detailed, name } });
    const writes = await Promise.allSettled([edit("Crêpes sucrées"), edit("Crêpes fines")]);
    assert.equal(writes.filter(({ status }) => status === "fulfilled").length, 1);
    assert.equal(writes.find(({ status }) => status === "rejected").reason.code, "recipe-changed");
    const archive = async (target, archived) => writeRecipe(db, member, group, { action: "archive", id: target, revision: (await recipe(target)).get("revision"), archived });
    await archive(id, true);
    await archive(simpleId, true);
    const historical = (await mealRef.get()).data();
    assert.equal(historical.title, dish.name);
    assert.equal(historical.recipe.name, dish.name);
    assert.equal(historical.recipe.portions, 4);
    assert.equal(historical.servings, 2);
    await assert.rejects(write({ ...legacy, action: "update", revision: (await oldRef.get()).get("revision"), recipeId: id }), { code: "invalid-recipe" });
    await write({ ...meal, action: "update", revision: historical.revision, recipeId: id, notes: "À réchauffer" });
    assert.deepEqual((await mealRef.get()).get("recipe"), historical.recipe);
    await write({ ...meal, action: "update", revision: (await mealRef.get()).get("revision"), recipeId: id, title: "Autre repas" });
    assert.equal((await mealRef.get()).get("recipe"), null);
    await archive(id, false);
    assert.equal((await recipe(id)).get("archived"), false);
    await administerMember(db, member, group, "leave", member.uid);
    await assertFails(listing(member));
    await assert.rejects(add(member, dish), { code: "forbidden" });
    const otherRecipe = db.doc(`groups/${other}/recipes/${foreign}`);
    await writeRecipe(db, outsider, other, { action: "archive", id: foreign, revision: (await otherRecipe.get()).get("revision"), archived: true });
    await assert.rejects(deleteFamilyGroup(db, outsider, other, "Recettes"), { code: "group-has-data" });
    const racing = await Promise.allSettled([add(owner, dish, race), deleteFamilyGroup(db, owner, race, "Recettes")]);
    assert.equal(racing.filter(({ status }) => status === "fulfilled").length, 1);
    assert.equal((await db.doc(`groups/${race}`).collection("recipes").get()).size, Number((await db.doc(`groups/${race}`).get()).exists));
  } finally { await env.cleanup(); await db.terminate(); await deleteApp(app); }
});
