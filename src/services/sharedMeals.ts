import { randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import type { Firestore } from "firebase-admin/firestore";
import { isMealDate, isMealSlot, mealId, mealLimits } from "../lib/mealPlanner.ts";
import type { MealInput } from "../lib/mealPlanner.ts";
import { GroupDeletionError as MealError } from "./deleteFamilyGroup.ts";
import { isRecipeId } from "../lib/recipes.ts";
import type { RecipeSnapshot } from "../lib/recipes.ts";

const invalid = () => new MealError(400, "invalid-fields");
const meta = ["action", "id", "date", "slot"];
const content = ["title", "notes", "servings", "recipeId"];

function parseCommand(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid();
  const data = value as Record<string, unknown>;
  const { action, date, slot, id, revision, title, notes, servings, recipeId } = data;
  if ((action !== "create" && action !== "update" && action !== "delete") ||
    !isMealDate(date) || !isMealSlot(slot) || id !== mealId(date, slot)) throw invalid();
  const allowed = [...meta, ...(action === "delete" ? [] : content), ...(action === "create" ? [] : ["revision"])];
  if (Object.keys(data).some((key) => !allowed.includes(key)) ||
    (action !== "create" && (typeof revision !== "string" || !/^[0-9a-f-]{36}$/.test(revision)))) throw invalid();
  if (recipeId != null && !isRecipeId(recipeId)) throw invalid();
  let meal: MealInput | null = null;
  if (action !== "delete") {
    if (typeof title !== "string" || title.length > mealLimits.title || !title.trim() ||
      typeof notes !== "string" || notes.length > mealLimits.notes ||
      (servings !== null && (typeof servings !== "number" || !Number.isInteger(servings) || servings < 1 || servings > mealLimits.servings))) {
      throw invalid();
    }
    meal = { date, slot, title: title.trim(), notes: notes.trim(), servings };
  }
  return { action, id, meal, revision, date, slot, recipeId };
}

export async function writeMeal(db: Firestore, actor: { uid: string; email_verified?: boolean }, groupId: string, value: unknown) {
  if (actor.email_verified !== true) throw new MealError(403, "forbidden");
  if (!/^[A-Za-z0-9]{20}$/.test(groupId)) throw invalid();
  const { action, id, meal, revision, date, slot, recipeId } = parseCommand(value);
  const group = db.collection("groups").doc(groupId);
  const member = group.collection("members").doc(actor.uid);
  const ref = group.collection("meals").doc(id);
  const nextRevision = randomUUID();
  await db.runTransaction(async (tx) => {
    const [parent, membership, previous] = await Promise.all([tx.get(group), tx.get(member), tx.get(ref)]);
    if (!parent.exists || membership.get("uid") !== actor.uid || !["owner", "admin", "member"].includes(membership.get("role"))) {
      throw new MealError(403, "forbidden");
    }
    if (action === "create" && previous.exists) throw new MealError(409, "slot-occupied");
    if (action !== "create" && (!previous.exists || previous.get("revision") !== revision || previous.get("date") !== date || previous.get("slot") !== slot)) {
      throw new MealError(409, "meal-changed");
    }
    let recipe: RecipeSnapshot | null = null;
    if (meal) {
      const historical: RecipeSnapshot | null | undefined = previous.get("recipe");
      const requested = recipeId === undefined ? historical?.id : recipeId;
      if (historical && requested === historical.id) {
        if (meal.title === historical.name) recipe = historical;
      } else if (isRecipeId(requested)) {
        const selected = await tx.get(group.collection("recipes").doc(requested));
        if (!selected.exists || selected.get("archived") !== false) throw new MealError(400, "invalid-recipe");
        if (selected.get("name") !== meal.title) throw new MealError(400, "recipe-name-changed");
        recipe = { id: requested, name: selected.get("name"), kind: selected.get("kind"),
          portions: selected.get("portions"), revision: selected.get("revision") };
      }
    }
    if (meal && action === "create") {
      const now = FieldValue.serverTimestamp();
      tx.create(ref, { ...meal, recipe, revision: nextRevision, createdBy: actor.uid, updatedBy: actor.uid, createdAt: now, updatedAt: now });
      // Serialize even the first meal with the group deletion transaction.
      tx.update(group, { updatedAt: now });
      return;
    }
    if (meal) tx.update(ref, { ...meal, recipe, revision: nextRevision, updatedBy: actor.uid, updatedAt: FieldValue.serverTimestamp() });
    else tx.delete(ref);
  });
  return id;
}
