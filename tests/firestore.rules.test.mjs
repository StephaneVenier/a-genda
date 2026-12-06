import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, deleteDoc, doc, getDoc, getDocs, onSnapshot, runTransaction, serverTimestamp, setDoc, updateDoc, writeBatch } from "firebase/firestore";
import { isConfirmedSnapshot, watchGroupCollection, watchGroupDocument } from "../src/services/groupSnapshots.ts";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { deleteFamilyGroup } from "../src/services/deleteFamilyGroup.ts";
import { manageInvitations, redeemInvitation } from "../src/services/invitations.ts";
import { afterAuthentication, forgetInvitation, pendingInvitation, rememberInvitation } from "../src/lib/invitationContinuation.ts";

let environment;
const groupId = "family";
const settings = { name: "Famille", description: "", color: "violet", icon: "home" };

test("invitation continuation survives authentication in the same tab and expires", () => {
  const entries = new Map();
  const storage = { getItem: (key) => entries.get(key), setItem: (key, value) => entries.set(key, value), removeItem: (key) => entries.delete(key) };
  assert.equal(afterAuthentication(storage), "/");
  rememberInvitation("opaque-secret", storage);
  assert.equal(afterAuthentication(storage), "/invitation");
  assert.equal(pendingInvitation(storage), "opaque-secret");
  assert.equal(pendingInvitation(storage, Date.now() + 3600001), null);
  rememberInvitation("other-secret", storage);
  forgetInvitation(storage);
  assert.equal(afterAuthentication(storage), "/");
});

before(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Firestore emulator required");
  environment = await initializeTestEnvironment({
    projectId: "demo-agenda-groups",
    firestore: { rules: await readFile(new URL("../firestore.rules", import.meta.url), "utf8") },
  });
  await environment.clearFirestore();
});
after(async () => { await environment?.cleanup(); });

function serverSnapshot(label, ref, predicate = () => true) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      stop();
      reject(new Error(`${label}: no server snapshot`));
    }, 10000);
    const watch = ref.type === "document" ? watchGroupDocument : watchGroupCollection;
    const stop = watch(ref, (snapshot) => {
      if (!predicate(snapshot)) return;
      clearTimeout(timer);
      stop();
      resolve(snapshot);
    }, (error) => {
      clearTimeout(timer);
      stop();
      reject(new Error(`${label}: ${error.code}`, { cause: error }));
    });
  });
}

function db(uid, verified = true) {
  return environment.authenticatedContext(uid, { email_verified: verified, email: `${uid}@example.com` }).firestore();
}

function createBatch(database, owner = "alice", id = groupId, includeIndex = true) {
  const batch = writeBatch(database);
  batch.set(doc(database, "groups", id), { ...settings, ownerId: owner, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  batch.set(doc(database, "groups", id, "members", owner), { uid: owner, role: "owner", displayName: "Alice", joinedAt: serverTimestamp() });
  if (includeIndex) batch.set(doc(database, "users", owner, "memberships", id), { groupId: id });
  return batch;
}

test("verified owner creates multiple groups atomically; partial and foreign batches fail", async () => {
  const alice = db("alice");
  await assertFails(createBatch(alice, "alice", groupId, false).commit());
  await assertFails(createBatch(alice, "bob").commit());
  await assertFails(createBatch(db("alice", false)).commit());
  await assertSucceeds(createBatch(alice).commit());
  await assertSucceeds(createBatch(alice, "alice", "another-family").commit());
  await assertSucceeds(getDoc(doc(alice, "groups", groupId)));
  await assertSucceeds(getDocs(collection(alice, "groups", groupId, "members")));
  await assertSucceeds(getDocs(collection(alice, "users", "alice", "memberships")));
});

test("outsiders, anonymous and unverified users cannot read or join the group", async () => {
  const bob = db("bob");
  const guest = environment.unauthenticatedContext().firestore();
  for (const database of [bob, db("alice", false), guest]) {
    await assertFails(getDoc(doc(database, "groups", groupId)));
    await assertFails(getDocs(collection(database, "groups", groupId, "members")));
    await assertFails(getDocs(collection(database, "users", "alice", "memberships")));
  }
  await assertFails(updateDoc(doc(bob, "groups", groupId), { name: "Autre", updatedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(bob, "groups", groupId, "members", "bob"), {
    uid: "bob", role: "owner", displayName: "Bob", joinedAt: serverTimestamp(),
  }));
  await assertFails(setDoc(doc(bob, "users", "bob", "memberships", groupId), { groupId }));
  await assertFails(getDocs(collection(db("alice"), "groups")));
});

test("owner and admin can edit settings; members, role changes and future collections are locked", async () => {
  await environment.withSecurityRulesDisabled(async (context) => {
    const seed = context.firestore();
    await setDoc(doc(seed, "groups", groupId, "members", "admin"), { uid: "admin", role: "admin" });
    await setDoc(doc(seed, "groups", groupId, "members", "member"), { uid: "member", role: "member" });
  });
  for (const uid of ["alice", "admin"]) {
    const database = db(uid);
    await assertSucceeds(updateDoc(doc(database, "groups", groupId), { name: "Nouveau nom", updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(database, "groups", groupId), { ownerId: "admin", updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(doc(database, "groups", groupId)));
  }
  const member = db("member");
  await assertSucceeds(getDoc(doc(member, "groups", groupId)));
  await assertFails(updateDoc(doc(member, "groups", groupId), { name: "Nouveau", updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(member, "groups", groupId, "members", "member"), { role: "admin" }));
  const event = doc(db("alice"), "groups", groupId, "events", "event");
  await assertFails(getDoc(event));
  await assertFails(setDoc(event, { name: "Événement" }));
});

test("existing profile rules work; active group requires verified membership", async () => {
  for (const uid of ["alice", "bob"]) {
    const profile = doc(db(uid, false), "users", uid);
    await assertSucceeds(setDoc(profile, {
      uid, email: `${uid}@example.com`, displayName: uid, avatarUrl: null,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    }));
    await assertSucceeds(getDoc(profile));
  }
  const selection = { activeGroupId: groupId, updatedAt: serverTimestamp() };
  await assertFails(updateDoc(doc(db("alice", false), "users", "alice"), selection));
  await assertFails(updateDoc(doc(db("bob"), "users", "bob"), selection));
  await assertSucceeds(updateDoc(doc(db("alice"), "users", "alice"), selection));
  await assertFails(getDoc(doc(db("bob"), "users", "alice")));
  await assertSucceeds(updateDoc(doc(db("alice"), "users", "alice"), { activeGroupId: null, updatedAt: serverTimestamp() }));
});

test("frontend subscriptions discover a newly committed group and restore its active selection", async () => {
  const alice = db("alice");
  const id = "live-family";
  const profile = doc(alice, "users", "alice");
  const index = collection(profile, "memberships");
  const group = doc(alice, "groups", id);
  let stopRaw;
  let pendingMetadata;
  try {
    stopRaw = onSnapshot(index, { includeMetadataChanges: true }, (snapshot) => {
      if (snapshot.metadata.hasPendingWrites && snapshot.docs.some((item) => item.id === id)) {
        pendingMetadata = snapshot.metadata;
      }
    });
    await serverSnapshot("initial index", index);
    const memberships = serverSnapshot("memberships", index, (snapshot) => snapshot.docs.some((item) => item.id === id));
    const [discovered] = await Promise.all([memberships, createBatch(alice, "alice", id).commit()]);
    assert.ok(discovered.docs.some((item) => item.id === id));
    assert.ok(pendingMetadata, "the SDK publishes an optimistic membership before confirmation");
    assert.equal(pendingMetadata.fromCache, false, "fromCache alone admits the optimistic membership");
    assert.equal(isConfirmedSnapshot(pendingMetadata), false);
  } finally {
    stopRaw?.();
  }

  const [details, members, account] = await Promise.all([
    serverSnapshot("group", group),
    serverSnapshot("members", collection(group, "members")),
    serverSnapshot("profile", profile),
  ]);
  assert.equal(details.data().ownerId, "alice");
  assert.equal(members.docs[0].data().role, "owner");
  assert.ok(account.exists());

  await runTransaction(alice, async (transaction) => {
    await transaction.get(profile);
    transaction.update(profile, { activeGroupId: id, updatedAt: serverTimestamp() });
  });
  assert.equal((await serverSnapshot("active group", profile)).data().activeGroupId, id);

  const bob = db("bob");
  const foreignGroup = doc(bob, "groups", id);
  await Promise.all([
    assert.rejects(serverSnapshot("foreign group", foreignGroup), /permission-denied/),
    assert.rejects(serverSnapshot("foreign members", collection(foreignGroup, "members")), /permission-denied/),
    assert.rejects(serverSnapshot("foreign index", collection(bob, "users", "alice", "memberships")), /permission-denied/),
    assert.rejects(serverSnapshot("unverified token", collection(db("alice", false), "users", "alice", "memberships")), /permission-denied/),
  ]);
});

test("direct and partial deletes are denied; server deletes only a verified sole owner's empty group", async () => {
  const app = initializeApp({ projectId: "demo-agenda-groups" }, "deletion-tests");
  const admin = getFirestore(app);
  const alice = db("alice");
  const actor = { uid: "alice", email_verified: true };
  const empty = "emptyGroup0000000000";
  const shared = "sharedGroup000000000";
  const populated = "populatedGroup000000";
  const nested = "nestedGroup000000000";
  const profile = doc(alice, "users", "alice");
  const reference = (id) => admin.collection("groups").doc(id);
  const call = (id, identity = actor) => deleteFamilyGroup(admin, identity, id);

  try {
    for (const id of [empty, shared, populated, nested]) {
      await assertSucceeds(createBatch(alice, "alice", id).commit());
    }
    await assertSucceeds(updateDoc(profile, { activeGroupId: empty, updatedAt: serverTimestamp() }));
    await reference(shared).collection("members").doc("bob").set({ uid: "bob", role: "admin" });
    await reference(populated).collection("events").doc("event").set({ title: "Test" });
    await reference(nested).collection("events").doc("missing").collection("children").doc("item").set({ value: true });

    await assertFails(deleteDoc(doc(alice, "groups", empty)));
    await assertFails(deleteDoc(doc(alice, "groups", empty, "members", "alice")));
    await assertFails(deleteDoc(doc(alice, "users", "alice", "memberships", empty)));
    const partial = writeBatch(alice);
    partial.delete(doc(alice, "groups", empty));
    partial.delete(doc(alice, "groups", empty, "members", "alice"));
    partial.update(profile, { activeGroupId: null, updatedAt: serverTimestamp() });
    await assertFails(partial.commit());
    assert.equal((await getDoc(profile)).data().activeGroupId, empty);
    await assert.rejects(call(empty, { uid: "bob", email_verified: true }), { code: "forbidden" });
    await assert.rejects(call(shared, { uid: "bob", email_verified: true }), { code: "forbidden" });
    await assert.rejects(call(empty, { uid: "alice", email_verified: false }), { code: "forbidden" });
    await assert.rejects(call(shared), { code: "group-has-other-members" });
    await assert.rejects(call(populated), { code: "group-has-data" });
    await assert.rejects(call(nested), { code: "group-has-data" });
    for (const id of [shared, populated, nested]) {
      assert.equal((await reference(id).get()).exists, true);
      assert.equal((await reference(id).collection("members").doc("alice").get()).exists, true);
    }

    await call(empty);
    assert.equal((await reference(empty).get()).exists, false);
    assert.equal((await reference(empty).collection("members").doc("alice").get()).exists, false);
    assert.equal((await getDoc(doc(alice, "users", "alice", "memberships", empty))).exists(), false);
    assert.equal((await getDoc(profile)).data().activeGroupId, null);
    await assert.rejects(call(empty), { code: "group-not-found" });
    await assertSucceeds(updateDoc(profile, { activeGroupId: shared, updatedAt: serverTimestamp() }));
  } finally {
    await admin.terminate();
    await deleteApp(app);
  }
});

test("invitation roles, expiry, consent, single use, rate limiting and group deletion", async () => {
  const app = initializeApp({ projectId: "demo-agenda-groups" }, "invitation-tests");
  const admin = getFirestore(app);
  const group = "inviteGroup000000000";
  const solo = "inviteSolo0000000000";
  const actor = (uid, email_verified = true) => ({ uid, email_verified });
  const manage = (uid, id, action, invitationId) => manageInvitations(admin, actor(uid), id, action, invitationId);
  const invite = (uid, id = group) => manage(uid, id, "create");
  const redeem = (uid, secret, accept = true) => redeemInvitation(admin, actor(uid), secret, accept);
  const groupRef = admin.doc(`groups/${group}`);
  try {
    await createBatch(db("alice"), "alice", group).commit();
    await createBatch(db("alice"), "alice", solo).commit();
    await groupRef.collection("members").doc("manager").set({ uid: "manager", role: "admin" });
    await groupRef.collection("members").doc("ordinary").set({ uid: "ordinary", role: "member" });
    for (const uid of ["invitee", "racer"]) await admin.doc(`users/${uid}`).set({ displayName: uid });

    await assert.rejects(invite("ordinary"), { code: "forbidden" });
    await assert.rejects(invite("outsider"), { code: "forbidden" });
    const shared = await invite("manager");
    const [record] = await manage("alice", group, "list");
    const ref = admin.doc(`groupInvitations/${record.id}`);
    const stored = (await ref.get()).data();
    assert.equal(stored.token, undefined);
    assert.equal(stored.code, undefined);
    assert.notEqual(stored.tokenHash, shared.token);
    await assertFails(getDoc(doc(db("alice"), "groupInvitations", record.id)));
    await assertFails(getDocs(collection(environment.unauthenticatedContext().firestore(), "groupInvitations")));
    await assertFails(setDoc(doc(db("alice"), "invitationAttempts", "alice"), { count: 0 }));
    await assertFails(updateDoc(doc(db("ordinary"), "groups", group, "members", "ordinary"), { role: "admin" }));
    await assert.rejects(redeemInvitation(admin, actor("invitee", false), shared.token, true), { code: "verification-required" });
    await assert.rejects(redeem("ordinary", shared.code), { code: "already-member" });
    assert.deepEqual(await redeem("invitee", shared.code.toLowerCase(), false), { groupName: "Famille" });
    assert.equal((await groupRef.collection("members").doc("invitee").get()).exists, false);

    const race = await Promise.allSettled([redeem("invitee", shared.token), redeem("racer", shared.code)]);
    assert.equal(race.filter((item) => item.status === "fulfilled").length, 1);
    assert.equal(race.find((item) => item.status === "rejected").reason.code, "accepted");
    const winner = race[0].status === "fulfilled" ? "invitee" : "racer";
    assert.equal((await groupRef.collection("members").doc(winner).get()).get("role"), "member");
    assert.equal((await admin.doc(`users/${winner}/memberships/${group}`).get()).get("groupId"), group);
    assert.equal((await admin.doc(`users/${winner}`).get()).get("activeGroupId"), group);
    assert.equal((await ref.get()).get("acceptedBy"), winner);
    await assert.rejects(redeem("racer", shared.token), { code: "accepted" });
    await assert.rejects(deleteFamilyGroup(admin, actor("alice"), group), { code: "group-has-other-members" });

    const expiring = await invite("alice", solo);
    const [expiry] = await manage("alice", solo, "list");
    await assert.rejects(manage("alice", group, "revoke", expiry.id), { code: "invalid" });
    await admin.doc(`groupInvitations/${expiry.id}`).update({ expiresAt: new Date(0) });
    assert.equal((await manage("alice", solo, "list"))[0].status, "expired");
    await assert.rejects(redeem("racer", expiring.code), { code: "expired" });
    const revoked = await invite("alice", solo);
    const current = (await manage("alice", solo, "list")).find((item) => item.status === "pending");
    await manage("alice", solo, "revoke", current.id);
    await assert.rejects(redeem("racer", revoked.token), { code: "revoked" });

    const deleted = await invite("alice", solo);
    await deleteFamilyGroup(admin, actor("alice"), solo);
    assert.equal((await admin.collection("groupInvitations").where("groupId", "==", solo).get()).size, 0);
    await assert.rejects(redeem("racer", deleted.token), { code: "invalid" });
    for (let i = 0; i < 20; i++) await assert.rejects(redeem("limited", "invalid"), { code: "invalid" });
    await assert.rejects(redeem("limited", revoked.token), { code: "rate-limit" });
  } finally {
    await admin.terminate();
    await deleteApp(app);
  }
});
