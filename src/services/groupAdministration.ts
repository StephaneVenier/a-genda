import { FieldValue } from "firebase-admin/firestore";
import type { Firestore } from "firebase-admin/firestore";
import { GroupDeletionError as GroupError } from "./deleteFamilyGroup.ts";

export const memberActions = ["promote", "demote", "remove", "leave", "transfer"] as const;
export type MemberAction = typeof memberActions[number];

export async function administerMember(
  db: Firestore,
  actor: { uid: string; email_verified?: boolean },
  groupId: string,
  action: MemberAction,
  memberId: string,
) {
  if (!actor.email_verified) throw new GroupError(403, "forbidden");
  if (!memberActions.includes(action) || !/^[A-Za-z0-9]{20}$/.test(groupId) ||
      !memberId || memberId.length > 128 || /[/]/.test(memberId) || [".", ".."].includes(memberId)) {
    throw new GroupError(400, "invalid-request");
  }
  const group = db.collection("groups").doc(groupId);
  const members = group.collection("members");
  const target = members.doc(memberId);
  const current = members.doc(actor.uid);
  const profile = db.collection("users").doc(memberId);
  const index = profile.collection("memberships").doc(groupId);

  await db.runTransaction(async (tx) => {
    const [details, acting, selected] = await Promise.all([tx.get(group), tx.get(current), tx.get(target)]);
    if (!details.exists || acting.get("uid") !== actor.uid) throw new GroupError(403, "forbidden");
    const actorRole = acting.get("role");
    const owner = actorRole === "owner" && details.get("ownerId") === actor.uid;
    const admin = actorRole === "admin";
    if (action === "leave") {
      if (memberId !== actor.uid || memberId === details.get("ownerId") ||
          (!admin && actorRole !== "member")) throw new GroupError(403, "forbidden");
    } else {
      if (memberId === actor.uid || (!owner && !(admin && action === "remove"))) throw new GroupError(403, "forbidden");
      if (!selected.exists) throw new GroupError(404, "member-not-found");
      const role = selected.get("role");
      if (selected.get("uid") !== memberId || memberId === details.get("ownerId") || !["member", "admin"].includes(role) ||
          (!owner && role !== "member")) throw new GroupError(403, "forbidden");
      if ((action === "promote" && role !== "member") || (action === "demote" && role !== "admin")) {
        throw new GroupError(409, "role-changed");
      }
    }

    const membership = await tx.get(index);
    if (membership.get("groupId") !== groupId) throw new GroupError(409, "inconsistent-membership");
    if (action === "transfer") {
      const [owners, previousIndex] = await Promise.all([
        tx.get(members.where("role", "==", "owner").limit(2)),
        tx.get(db.collection("users").doc(actor.uid).collection("memberships").doc(groupId)),
      ]);
      if (owners.size !== 1 || owners.docs[0].id !== actor.uid || previousIndex.get("groupId") !== groupId) {
        throw new GroupError(409, "inconsistent-membership");
      }
      // Membership indexes store only the group ID. Roles live on member documents.
      tx.update(current, { role: "admin" });
      tx.update(target, { role: "owner" });
      tx.update(group, { ownerId: memberId, updatedAt: FieldValue.serverTimestamp() });
      return;
    }
    if (action === "promote") {
      tx.update(target, { role: "admin" });
      return;
    }

    const invitations = await tx.get(db.collection("groupInvitations").where("groupId", "==", groupId).limit(101));
    if (invitations.size > 100) throw new GroupError(409, "operation-too-large");
    if (action === "demote") {
      tx.update(target, { role: "member" });
    } else {
      const account = await tx.get(profile);
      if ((await target.listCollections()).length || (await index.listCollections()).length) throw new GroupError(409, "group-has-data");
      tx.delete(target);
      tx.delete(index);
      if (account.get("activeGroupId") === groupId) {
        tx.update(profile, { activeGroupId: null, updatedAt: FieldValue.serverTimestamp() });
      }
    }
    for (const invite of invitations.docs) {
      if (invite.get("createdBy") === memberId && invite.get("status") === "pending") {
        tx.update(invite.ref, { status: "revoked", revokedAt: FieldValue.serverTimestamp() });
      }
    }
  });
}
