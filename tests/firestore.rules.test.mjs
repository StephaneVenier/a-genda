import { after, before, test } from "node:test";
import { readFile } from "node:fs/promises";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc, writeBatch } from "firebase/firestore";

let environment;
const groupId = "family";
const settings = { name: "Famille", description: "", color: "violet", icon: "home" };

before(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Firestore emulator required");
  environment = await initializeTestEnvironment({
    projectId: "demo-agenda-groups",
    firestore: { rules: await readFile(new URL("../firestore.rules", import.meta.url), "utf8") },
  });
  await environment.clearFirestore();
});
after(async () => { await environment?.cleanup(); });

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
