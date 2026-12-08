import { createHash, randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import type { Firestore } from "firebase-admin/firestore";
import { GroupDeletionError as ShoppingError } from "./deleteFamilyGroup.ts";
import { shoppingCategories, shoppingLimits, shoppingUnits } from "../lib/shopping.ts";
import type { ShoppingDetails } from "../lib/shopping.ts";

const invalid = () => new ShoppingError(400, "invalid-fields");
const isId = (id: unknown): id is string => typeof id === "string" && /^[A-Za-z0-9]{20}$/.test(id);
const isRevision = (value: unknown) => typeof value === "string" && /^[a-f0-9-]{36}$/.test(value);
function fields(value: unknown, allowed: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((key) => !allowed.includes(key))) throw invalid();
  return value as Record<string, unknown>;
}
export function shoppingDetails(value: unknown): ShoppingDetails {
  const { name, quantity = null, unit = null, category = "other", notes = "" } = fields(value, ["name", "quantity", "unit", "category", "notes"]);
  if (typeof name !== "string" || !name.trim() || name.length > shoppingLimits.name ||
    typeof notes !== "string" || notes.length > shoppingLimits.notes ||
    typeof category !== "string" || !Object.hasOwn(shoppingCategories, category) ||
    (unit !== null && (typeof unit !== "string" || !Object.hasOwn(shoppingUnits, unit))) ||
    (quantity !== null && (typeof quantity !== "number" || !Number.isFinite(quantity) ||
      quantity < shoppingLimits.minQuantity || quantity > shoppingLimits.maxQuantity))) throw invalid();
  return { name: name.trim(), notes: notes.trim(), quantity, unit: unit as ShoppingDetails["unit"], category: category as ShoppingDetails["category"] };
}

export async function writeShopping(db: Firestore, actor: { uid: string; email_verified?: boolean }, groupId: string, value: unknown) {
  if (actor.email_verified !== true) throw new ShoppingError(403, "forbidden");
  if (!isId(groupId)) throw invalid();
  const { action } = fields(value, ["action", "id", "revision", "details", "purchased", "scope", "fingerprint"]);
  const allowed = action === "create" ? ["details"] : action === "update" ? ["id", "revision", "details"]
    : action === "status" ? ["id", "purchased"] : action === "delete" ? ["id", "revision"]
      : action === "preview" ? ["scope"] : action === "clear" ? ["scope", "fingerprint"] : null;
  if (!allowed) throw invalid();
  const { id, revision, details, purchased, scope, fingerprint } = fields(value, ["action", ...allowed]);
  const bulk = action === "preview" || action === "clear";
  if (!bulk && action !== "create" && !isId(id)) throw invalid();
  if ((action === "update" || action === "delete") && !isRevision(revision)) throw invalid();
  if (action === "status" && typeof purchased !== "boolean") throw invalid();
  if (bulk && scope !== "purchased" && scope !== "all") throw invalid();
  if (action === "clear" && (typeof fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(fingerprint))) throw invalid();
  const content = action === "create" || action === "update" ? shoppingDetails(details) : null;
  const group = db.collection("groups").doc(groupId);
  const items = group.collection("shoppingItems");
  const newRevision = randomUUID();
  return db.runTransaction(async (tx) => {
    const [parent, member] = await tx.getAll(group, group.collection("members").doc(actor.uid));
    if (!parent.exists || member.get("uid") !== actor.uid || !["owner", "admin", "member"].includes(member.get("role"))) {
      throw new ShoppingError(403, "forbidden");
    }
    if (bulk) {
      const request = scope === "purchased" ? items.where("purchased", "==", true) : items;
      const snapshot = await tx.get(request.limit(shoppingLimits.items + 1));
      if (snapshot.size > shoppingLimits.items) throw new ShoppingError(409, "shopping-limit");
      const signature = createHash("sha256").update(JSON.stringify([groupId, scope, snapshot.docs.map((item) =>
        [item.id, item.updateTime?.seconds, item.updateTime?.nanoseconds, item.get("revision")])])).digest("hex");
      if (action === "preview") return { count: snapshot.size, fingerprint: signature };
      if (fingerprint !== signature) throw new ShoppingError(409, "shopping-changed");
      for (const item of snapshot.docs) tx.delete(item.ref);
      return { removed: snapshot.size };
    }
    const now = FieldValue.serverTimestamp();
    const stamp = { revision: newRevision, updatedAt: now, updatedBy: actor.uid };
    if (action === "create") {
      const existing = await tx.get(items.limit(shoppingLimits.items));
      if (existing.size >= shoppingLimits.items) throw new ShoppingError(409, "shopping-limit");
      const ref = items.doc();
      tx.create(ref, { ...content, ...stamp, detailsRevision: newRevision, source: "manual", purchased: false,
        purchasedBy: null, purchasedAt: null, createdBy: actor.uid, createdAt: now });
      tx.update(group, { updatedAt: now });
      return { id: ref.id };
    }
    const ref = items.doc(id as string);
    const previous = await tx.get(ref);
    if (!previous.exists) throw new ShoppingError(404, "item-missing");
    if (action === "status") {
      if (previous.get("purchased") !== purchased) tx.update(ref, { ...stamp, purchased,
        purchasedBy: purchased ? actor.uid : null, purchasedAt: purchased ? now : null });
    } else {
      if (previous.get(action === "update" ? "detailsRevision" : "revision") !== revision) throw new ShoppingError(409, "item-changed");
      if (action === "update") tx.update(ref, { ...content, ...stamp, detailsRevision: newRevision });
      else tx.delete(ref);
    }
    return { id };
  });
}
