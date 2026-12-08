import { createHash, randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import type { DocumentSnapshot, Firestore } from "firebase-admin/firestore";
import { isMealDate, mealId, mealWeek } from "../lib/mealPlanner.ts";
import { ingredientToShoppingUnit, proposedQuantity } from "../lib/menuShopping.ts";
import type { MenuOrigin, MenuPreview } from "../lib/menuShopping.ts";
import { isRecipeId, recipeLimits } from "../lib/recipes.ts";
import { shoppingLimits } from "../lib/shopping.ts";
import type { ShoppingProvenance } from "../lib/shopping.ts";
import { consolidateShopping, normalizeIngredient } from "../lib/shoppingConsolidation.ts";
import { GroupDeletionError as ImportError } from "./deleteFamilyGroup.ts";
import { shoppingDetails } from "./sharedShopping.ts";
import { recipeInput } from "./sharedRecipes.ts";

const invalid = () => new ImportError(400, "invalid-fields");
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
function fields(value: unknown, allowed: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((key) => !allowed.includes(key))) throw invalid();
  return value as Record<string, unknown>;
}
const version = (doc: DocumentSnapshot) => [doc.id, doc.exists, doc.updateTime?.seconds, doc.updateTime?.nanoseconds];

export async function importMenuShopping(db: Firestore, actor: { uid: string; email_verified?: boolean }, groupId: string, value: unknown) {
  if (actor.email_verified !== true) throw new ImportError(403, "forbidden");
  if (!isRecipeId(groupId)) throw invalid();
  const { action, date, requestId, fingerprint, selection, consolidate } = fields(value, ["action", "date", "requestId", "fingerprint", "selection", "consolidate"]);
  if ((action !== "menu-preview" && action !== "menu-confirm") || !isMealDate(date)) throw invalid();
  const confirm = action === "menu-confirm";
  if (confirm ? typeof requestId !== "string" || !/^[a-f0-9-]{36}$/.test(requestId) ||
      typeof fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(fingerprint) ||
      !Array.isArray(selection) || !selection.length || selection.length > (consolidate ? 14 * recipeLimits.ingredients : shoppingLimits.items) ||
      (consolidate !== undefined && typeof consolidate !== "boolean")
    : requestId !== undefined || fingerprint !== undefined || selection !== undefined || consolidate !== undefined) throw invalid();
  const choices = Array.isArray(selection) ? selection.map((raw) => {
    const choice = fields(raw, ["id", "quantity", "unit", "category", "useCurrent", "useReference"]);
    if (typeof choice.id !== "string" || !/^\d{4}-\d{2}-\d{2}_(lunch|dinner):\d{1,2}$/.test(choice.id) ||
        typeof choice.useCurrent !== "boolean" || typeof choice.useReference !== "boolean" || !Object.hasOwn(choice, "quantity") ||
        !Object.hasOwn(choice, "unit") || !Object.hasOwn(choice, "category")) throw invalid();
    const details = shoppingDetails({ name: "ingredient", quantity: choice.quantity, unit: choice.unit, category: choice.category });
    return { id: choice.id, useCurrent: choice.useCurrent, useReference: choice.useReference,
      quantity: details.quantity, unit: details.unit, category: details.category };
  }) : [];
  if (new Set(choices.map(({ id }) => id)).size !== choices.length) throw invalid();
  const week = mealWeek(date);
  const nonce = confirm ? requestId as string : randomUUID();
  const group = db.collection("groups").doc(groupId);
  const items = group.collection("shoppingItems");
  const payload = hash([week.start, fingerprint, choices.toSorted((a, b) => a.id.localeCompare(b.id)), ...(consolidate ? [true] : [])]);
  return db.runTransaction(async (tx) => {
    const [parent, member] = await tx.getAll(group, group.collection("members").doc(actor.uid));
    if (!parent.exists || member.get("uid") !== actor.uid || !["owner", "admin", "member"].includes(member.get("role"))) {
      throw new ImportError(403, "forbidden");
    }
    const identity = [groupId, parent.createTime?.seconds, parent.createTime?.nanoseconds, actor.uid, nonce];
    const receipt = db.collection("shoppingImportReceipts").doc(hash(identity));
    if (confirm) {
      const previous = await tx.get(receipt);
      if (previous.exists) {
        if (previous.get("payload") !== payload) throw new ImportError(409, "menu-already-confirmed");
        return { added: previous.get("added") as number };
      }
    }
    const meals = await tx.getAll(...week.days.flatMap((day) => (["lunch", "dinner"] as const)
      .map((slot) => group.collection("meals").doc(mealId(day, slot)))));
    const ids = [...new Set(meals.map((meal) => meal.get("recipe")?.id).filter(isRecipeId))].sort();
    const recipes = ids.length ? await tx.getAll(...ids.map((id) => group.collection("recipes").doc(id))) : [];
    const recipeMap = new Map(recipes.map((doc) => [doc.id, doc]));
    const signature = hash([identity, week.start, meals.map(version), recipes.map(version)]);
    if (confirm && fingerprint !== signature) throw new ImportError(409, "menu-changed");
    const existing = await tx.get(items.limit(shoppingLimits.items));
    const existingItems = existing.docs.flatMap((item) => {
      try {
        const { name, quantity, unit } = shoppingDetails({ name: item.get("name"), quantity: item.get("quantity"), unit: item.get("unit") });
        return [{ name, quantity, unit, purchased: item.get("purchased") === true }];
      } catch { return []; }
    });
    const names = new Set(existingItems.map(({ name }) => normalizeIngredient(name)));
    const result: MenuPreview = { requestId: nonce, fingerprint: signature, week: week.start,
      meals: 0, usable: 0, ignored: 0, review: 0, capacity: shoppingLimits.items - existing.size, origins: [], existing: [] };
    const candidates = new Map<string, { origin: MenuOrigin; recipeId: string; recipeRevision: string }>();
    for (const meal of meals) {
      if (!meal.exists) continue;
      result.meals++;
      const link = meal.get("recipe");
      if (link == null) { result.ignored++; continue; }
      const recipe = recipeMap.get(link.id);
      const revision: unknown = recipe?.get("revision");
      const archived: unknown = recipe?.get("archived");
      const title: unknown = meal.get("title");
      const origin: MenuOrigin = { id: meal.id, title: typeof title === "string" ? title.slice(0, shoppingLimits.name) : meal.id, recipeName: null,
        versionChanged: link.revision !== revision, archived: archived === true, issue: null, ingredients: [] };
      if (!recipe?.exists) origin.issue = "missing";
      else try {
        const { name, kind, description, category, portions, prepMinutes, cookMinutes, notes, ingredients, instructions } = recipe.data()!;
        if (typeof revision !== "string" || !/^[a-f0-9-]{36}$/.test(revision) || typeof archived !== "boolean" ||
            typeof title !== "string" || !title.trim() || title.length > shoppingLimits.name) throw invalid();
        const current = recipeInput({ name, kind, description, category, portions, prepMinutes, cookMinutes, notes, ingredients, instructions });
        origin.recipeName = current.name;
        origin.ingredients = current.ingredients.map((item, index) => {
          const id = meal.id + ":" + index;
          candidates.set(id, { origin, recipeId: recipe.id, recipeRevision: revision });
          return { id, mealId: meal.id, name: item.name, ...proposedQuantity(item.quantity, meal.get("servings"), current.portions),
            unit: item.unit === null ? null : ingredientToShoppingUnit[item.unit], category: "other", duplicate: names.has(normalizeIngredient(item.name)) };
        });
      } catch { origin.issue = "invalid"; }
      result.origins.push(origin);
      if (origin.issue || origin.archived || origin.versionChanged || origin.ingredients.some((item) => item.needsReference || item.invalid)) result.review++;
      if (origin.ingredients.length) result.usable++;
      else if (!origin.issue) result.ignored++;
    }
    if (!confirm) {
      const proposedNames = new Set(result.origins.flatMap(({ ingredients }) => ingredients.map(({ name }) => normalizeIngredient(name))));
      return { ...result, existing: existingItems.filter(({ name }) => proposedNames.has(normalizeIngredient(name))) };
    }
    const selected = choices.map((choice) => {
      const candidate = candidates.get(choice.id);
      const proposal = candidate?.origin.ingredients.find((item) => item.id === choice.id);
      if (!candidate || !proposal || ((candidate.origin.versionChanged || candidate.origin.archived) && !choice.useCurrent) ||
          (proposal.needsReference && !choice.useReference) || (proposal.invalid && choice.quantity === null)) throw invalid();
      const details = shoppingDetails({ name: proposal.name, quantity: choice.quantity, category: choice.category, unit: choice.unit });
      return { ...details, id: choice.id, contribution: { mealId: proposal.mealId, recipeId: candidate.recipeId,
        recipeRevision: candidate.recipeRevision, mealTitle: candidate.origin.title, quantity: details.quantity } };
    });
    const groups = consolidateShopping(selected, consolidate === true);
    if (groups.length > result.capacity) throw new ImportError(409, "shopping-limit");
    const additions = groups.map(({ members, invalid: invalidTotal, name, category, unit, quantity }) => {
      if (invalidTotal) throw new ImportError(400, "consolidation-quantity");
      const provenance: ShoppingProvenance = members.length === 1 ? { week: week.start, ...members[0].contribution }
        : { week: week.start, quantity: quantity!, contributions: members.map((item) => ({
          ...item.contribution, ingredientIndex: Number(item.id.split(":")[1]), unit: item.unit,
        })) };
      if (Buffer.byteLength(JSON.stringify(provenance)) > 262144) throw new ImportError(400, "consolidation-size");
      return { ...shoppingDetails({ name, category, unit, quantity }), provenance };
    });
    const now = FieldValue.serverTimestamp();
    for (const addition of additions) {
      const revision = randomUUID();
      tx.create(items.doc(), { ...addition, revision, detailsRevision: revision, source: "menu", purchased: false,
        purchasedBy: null, purchasedAt: null, createdBy: actor.uid, updatedBy: actor.uid, createdAt: now, updatedAt: now });
    }
    tx.create(receipt, { payload, added: additions.length });
    tx.update(group, { updatedAt: now });
    return { added: additions.length };
  });
}
