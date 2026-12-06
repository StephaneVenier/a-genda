import { createHash, randomBytes } from "node:crypto";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import type { Firestore, Transaction } from "firebase-admin/firestore";

type Actor = { uid: string; email_verified?: boolean };
type Status = "pending" | "accepted" | "revoked" | "expired";
type RecordData = { groupId: string; createdBy: string; status: Status; expiresAt: Timestamp };
const week = 7 * 86400000;
const windowMs = 15 * 60000;
const digest = (value: string) => createHash("sha256").update(value).digest("hex");

export class InvitationError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, status: number) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

function verified(actor: Actor) {
  if (!actor.email_verified) throw new InvitationError("verification-required", 403);
}

async function manager(tx: Transaction, db: Firestore, groupId: string, uid: string) {
  const group = db.collection("groups").doc(groupId);
  const [snapshot, member] = await Promise.all([tx.get(group), tx.get(group.collection("members").doc(uid))]);
  if (!snapshot.exists) throw new InvitationError("group-unavailable", 404);
  const role = member.get("role");
  if ((role !== "owner" || snapshot.get("ownerId") !== uid) && role !== "admin") {
    throw new InvitationError("forbidden", 403);
  }
  return snapshot;
}

function statusOf(data: RecordData): Status {
  return data.status === "pending" && data.expiresAt.toMillis() <= Date.now() ? "expired" : data.status;
}

export async function manageInvitations(db: Firestore, actor: Actor, groupId: string, action: "list" | "create" | "revoke", id?: string) {
  verified(actor);
  const collection = db.collection("groupInvitations");
  return db.runTransaction(async (tx) => {
    await manager(tx, db, groupId, actor.uid);
    if (action === "list") {
      const items = await tx.get(collection.where("groupId", "==", groupId).limit(100));
      return items.docs.map((item) => {
        const data = item.data() as RecordData;
        return { id: item.id, status: statusOf(data), expiresAt: data.expiresAt.toMillis() };
      });
    }
    if (action === "revoke") {
      if (!id) throw new InvitationError("invalid", 400);
      const ref = collection.doc(id);
      const invitation = await tx.get(ref);
      const data = invitation.data() as RecordData | undefined;
      if (!data || data.groupId !== groupId) throw new InvitationError("invalid", 404);
      const status = statusOf(data);
      if (status !== "pending") throw new InvitationError(status, 409);
      tx.update(ref, { status: "revoked", revokedAt: FieldValue.serverTimestamp() });
      return null;
    }
    const existing = await tx.get(collection.where("groupId", "==", groupId).limit(100));
    if (existing.size >= 100) throw new InvitationError("invitation-limit", 429);
    const ref = collection.doc();
    const token = randomBytes(32).toString("base64url");
    const rawCode = randomBytes(10).toString("hex").toUpperCase();
    const code = rawCode.replace(/(.{5})(?=.)/g, "$1-");
    const expiresAt = Timestamp.fromMillis(Date.now() + week);
    tx.create(ref, {
      groupId, createdBy: actor.uid, createdAt: FieldValue.serverTimestamp(), expiresAt,
      status: "pending", tokenHash: digest(token), codeHash: digest(rawCode),
    });
    return { token, code, expiresAt: expiresAt.toMillis() };
  });
}

async function chargeAttempt(db: Firestore, uid: string) {
  const ref = db.collection("invitationAttempts").doc(uid);
  await db.runTransaction(async (tx) => {
    const current = await tx.get(ref);
    const now = Date.now();
    const start = current.get("startedAt") ?? 0;
    const fresh = now - start >= windowMs;
    const count = fresh ? 0 : current.get("count") ?? 0;
    if (count >= 20) throw new InvitationError("rate-limit", 429);
    tx.set(ref, { startedAt: fresh ? now : start, count: count + 1 });
  });
}

export async function redeemInvitation(db: Firestore, actor: Actor, secret: string, accept: boolean) {
  verified(actor);
  await chargeAttempt(db, actor.uid);
  const code = secret.replace(/[\s-]/g, "").toUpperCase();
  const isCode = /^[0-9A-F]{20}$/.test(code);
  if (!isCode && !/^[A-Za-z0-9_-]{43}$/.test(secret)) throw new InvitationError("invalid", 404);
  return db.runTransaction(async (tx) => {
    const matches = await tx.get(db.collection("groupInvitations")
      .where(isCode ? "codeHash" : "tokenHash", "==", digest(isCode ? code : secret)).limit(2));
    if (matches.size !== 1) throw new InvitationError("invalid", 404);
    const invitation = matches.docs[0];
    const data = invitation.data() as RecordData;
    const status = statusOf(data);
    if (status !== "pending") throw new InvitationError(status, 409);
    const group = await manager(tx, db, data.groupId, data.createdBy).catch((error: unknown) => {
      if (error instanceof InvitationError) throw new InvitationError("group-unavailable", 404);
      throw error;
    });
    const profile = db.collection("users").doc(actor.uid);
    const member = group.ref.collection("members").doc(actor.uid);
    const index = profile.collection("memberships").doc(group.id);
    const [existing, indexed, account] = await Promise.all([tx.get(member), tx.get(index), tx.get(profile)]);
    if (existing.exists || indexed.exists) throw new InvitationError("already-member", 409);
    if (accept) {
      if (!account.exists) throw new InvitationError("profile-required", 409);
      const name = account.get("displayName");
      tx.create(member, {
        uid: actor.uid, role: "member", joinedAt: FieldValue.serverTimestamp(),
        displayName: typeof name === "string" && name.trim() ? name.slice(0, 120) : "Membre",
      });
      tx.create(index, { groupId: group.id });
      tx.update(invitation.ref, { status: "accepted", acceptedBy: actor.uid, acceptedAt: FieldValue.serverTimestamp() });
      tx.update(profile, { activeGroupId: group.id, updatedAt: FieldValue.serverTimestamp() });
    }
    return { groupName: group.get("name") as string };
  });
}
