import { createHash, randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import type { DocumentSnapshot, Firestore } from "firebase-admin/firestore";
import { GroupDeletionError as CopyError } from "./deleteFamilyGroup.ts";
import { copyPairs } from "../lib/mealCopy.ts";
import type { CopyContent, MealCopyTarget, MealPosition } from "../lib/mealCopy.ts";
import { isMealDate, isMealSlot, mealId, mealLimits } from "../lib/mealPlanner.ts";
import { isRecipeId, recipeLimits, recipeTypes } from "../lib/recipes.ts";

const invalid = () => new CopyError(400, "invalid-fields");
function fields(value: unknown, allowed: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((key) => !allowed.includes(key))) throw invalid();
  return value as Record<string, unknown>;
}
function position(value: unknown): MealPosition {
  const { date, slot } = fields(value, ["date", "slot"]);
  if (!isMealDate(date) || !isMealSlot(slot)) throw invalid();
  return { date, slot };
}
function parseCopy(value: unknown) {
  const { action, target, fingerprint } = fields(value, ["action", "target", "fingerprint"]);
  if (action !== "preview" && action !== "copy") throw invalid();
  if (action === "preview" ? fingerprint !== undefined : typeof fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(fingerprint)) throw invalid();
  const { kind, from, to } = fields(target, ["kind", "from", "to"]);
  let plan: MealCopyTarget;
  if (kind === "meal") plan = { kind, from: position(from), to: position(to) };
  else if (kind === "week" && isMealDate(from) && isMealDate(to)) plan = { kind, from, to };
  else throw invalid();
  try { return { action, fingerprint, kind, pairs: copyPairs(plan) }; }
  catch (error) {
    if (error instanceof Error && error.message === "same-destination") throw new CopyError(400, error.message);
    throw invalid();
  }
}

function sourceContent(snapshot: DocumentSnapshot, from: MealPosition): CopyContent {
  const data = snapshot.data();
  const bad = () => new CopyError(409, "source-invalid");
  if (!data || data.date !== from.date || data.slot !== from.slot || typeof data.revision !== "string" ||
      typeof data.title !== "string" || !data.title.trim() || data.title.length > mealLimits.title ||
      typeof data.notes !== "string" || data.notes.length > mealLimits.notes ||
      (data.servings !== null && (!Number.isInteger(data.servings) || data.servings < 1 || data.servings > mealLimits.servings))) throw bad();
  const historical = data.recipe;
  if (historical != null && (!isRecipeId(historical.id) || typeof historical.name !== "string" || historical.name !== data.title ||
      typeof historical.kind !== "string" || !Object.hasOwn(recipeTypes, historical.kind) || typeof historical.revision !== "string" ||
      (historical.portions !== null && (!Number.isInteger(historical.portions) || historical.portions < 1 || historical.portions > recipeLimits.portions)))) throw bad();
  return { ...from, title: data.title, notes: data.notes, servings: data.servings, recipe: historical == null ? null : {
    id: historical.id, name: historical.name, kind: historical.kind, portions: historical.portions, revision: historical.revision,
  } };
}

export async function copyMeals(db: Firestore, actor: { uid: string; email_verified?: boolean }, groupId: string, value: unknown) {
  if (actor.email_verified !== true) throw new CopyError(403, "forbidden");
  if (!isRecipeId(groupId)) throw invalid();
  const { action, fingerprint, kind, pairs } = parseCopy(value);
  const group = db.collection("groups").doc(groupId);
  const meals = group.collection("meals");
  const source = pairs.map(({ from }) => meals.doc(mealId(from.date, from.slot)));
  const destination = pairs.map(({ to }) => meals.doc(mealId(to.date, to.slot)));
  return db.runTransaction(async (tx) => {
    const [parent, member] = await tx.getAll(group, group.collection("members").doc(actor.uid));
    if (!parent.exists || member.get("uid") !== actor.uid || !["owner", "admin", "member"].includes(member.get("role"))) {
      throw new CopyError(403, "forbidden");
    }
    const snapshots = await tx.getAll(...source, ...destination);
    const signature = createHash("sha256").update(JSON.stringify([groupId, kind, pairs, snapshots.map((snap) =>
      [snap.exists, snap.updateTime?.seconds, snap.updateTime?.nanoseconds, snap.get("revision")])])).digest("hex");
    if (action === "copy" && fingerprint !== signature) throw new CopyError(409, "copy-changed");
    const entries = pairs.flatMap(({ from, to }, index) => snapshots[index].exists
      ? [{ index, to, content: sourceContent(snapshots[index], from), occupied: snapshots[index + pairs.length].exists }] : []);
    const conflicts = entries.filter((entry) => entry.occupied).map((entry) => entry.to);
    const available = entries.filter((entry) => !entry.occupied);
    if (action === "preview") return {
      fingerprint: signature, total: entries.length, available: available.length, conflicts,
      meal: kind === "meal" ? entries[0]?.content ?? null : null,
    };
    if (kind === "meal" && conflicts.length) throw new CopyError(409, "slot-occupied");
    if (available.length) {
      const now = FieldValue.serverTimestamp();
      for (const { index, to, content } of available) {
        tx.create(destination[index], { ...content, ...to, revision: randomUUID(), createdBy: actor.uid, updatedBy: actor.uid,
          createdAt: now, updatedAt: now });
      }
      tx.update(group, { updatedAt: now });
    }
    return { copied: available.length, skipped: conflicts.length };
  });
}
