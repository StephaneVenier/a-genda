import { randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import type { Firestore } from "firebase-admin/firestore";
import { ingredientUnits, isRecipeId, recipeCategories, recipeLimits, recipeTypes } from "../lib/recipes.ts";
import type { Ingredient, RecipeInput } from "../lib/recipes.ts";
import { GroupDeletionError as RecipeError } from "./deleteFamilyGroup.ts";

const invalid = () => new RecipeError(400, "invalid-fields");
function fields(value: unknown, keys: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((key) => !keys.includes(key))) throw invalid();
  return value as Record<string, unknown>;
}
function string(value: unknown, max: number, required = false) {
  if (typeof value !== "string" || value.length > max || (required && !value.trim())) throw invalid();
  return value.trim();
}
function number(value: unknown, min: number, max: number, integer = true) {
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) throw invalid();
  return value;
}
function code<T extends object>(value: unknown, choices: T): keyof T {
  if (typeof value !== "string" || !Object.hasOwn(choices, value)) throw invalid();
  return value as keyof T;
}
export function recipeInput(value: unknown): RecipeInput {
  const data = fields(value, ["name", "kind", "description", "category", "portions", "prepMinutes", "cookMinutes", "notes", "ingredients", "instructions"]);
  const kind = code(data.kind, recipeTypes);
  if (!Array.isArray(data.ingredients) || data.ingredients.length > recipeLimits.ingredients || (kind === "dish" && data.ingredients.length)) throw invalid();
  const ingredients: Ingredient[] = data.ingredients.map((value) => {
    const item = fields(value, ["name", "quantity", "unit"]);
    return { name: string(item.name, recipeLimits.ingredientName, true), quantity: number(item.quantity, 0.001, recipeLimits.quantity, false),
      unit: item.unit === null ? null : code(item.unit, ingredientUnits) };
  });
  const instructions = string(data.instructions, recipeLimits.instructions);
  if (kind === "dish" && instructions) throw invalid();
  const recipe = { kind, ingredients, instructions, name: string(data.name, recipeLimits.name, true),
    description: string(data.description, recipeLimits.description), notes: string(data.notes, recipeLimits.notes),
    category: data.category === null ? null : code(data.category, recipeCategories),
    portions: number(data.portions, 1, recipeLimits.portions), prepMinutes: number(data.prepMinutes, 0, recipeLimits.minutes),
    cookMinutes: number(data.cookMinutes, 0, recipeLimits.minutes) };
  if (Buffer.byteLength(JSON.stringify(recipe)) > recipeLimits.documentBytes) throw invalid();
  return recipe;
}

export async function writeRecipe(db: Firestore, actor: { uid: string; email_verified?: boolean }, groupId: string, value: unknown) {
  if (actor.email_verified !== true) throw new RecipeError(403, "forbidden");
  if (!isRecipeId(groupId)) throw invalid();
  const command = fields(value, ["action", "id", "revision", "recipe", "archived"]);
  const { action, id, revision, archived } = command;
  if (action !== "create" && action !== "update" && action !== "archive") throw invalid();
  if (action === "create" ? ("id" in command || "revision" in command) :
    (!isRecipeId(id) || typeof revision !== "string" || !/^[0-9a-f-]{36}$/.test(revision))) throw invalid();
  if (action === "archive" ? (typeof archived !== "boolean" || "recipe" in command) : ("archived" in command)) throw invalid();
  const recipe = action === "archive" ? null : recipeInput(command.recipe);
  const group = db.collection("groups").doc(groupId);
  const items = group.collection("recipes");
  const ref = action === "create" ? items.doc() : items.doc(id as string);
  const nextRevision = randomUUID();
  await db.runTransaction(async (tx) => {
    const [parent, member, previous] = await Promise.all([tx.get(group), tx.get(group.collection("members").doc(actor.uid)), tx.get(ref)]);
    if (!parent.exists || member.get("uid") !== actor.uid || !["owner", "admin", "member"].includes(member.get("role"))) {
      throw new RecipeError(403, "forbidden");
    }
    const now = FieldValue.serverTimestamp();
    const stamp = { revision: nextRevision, updatedBy: actor.uid, updatedAt: now };
    if (action === "create") {
      tx.create(ref, { ...recipe, ...stamp, archived: false, createdBy: actor.uid, createdAt: now });
      tx.update(group, { updatedAt: now });
    } else {
      if (!previous.exists || previous.get("revision") !== revision) throw new RecipeError(409, "recipe-changed");
      tx.update(ref, action === "archive" ? { archived, ...stamp } : { ...recipe, ...stamp });
    }
  });
  return ref.id;
}
