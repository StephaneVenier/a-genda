import assert from "node:assert/strict";
import { test } from "node:test";
import { deleteApp, initializeApp } from "firebase/app";
import { applyActionCode, connectAuthEmulator, createUserWithEmailAndPassword, getAuth, sendEmailVerification, signInWithEmailAndPassword } from "firebase/auth";
import { collection, connectFirestoreEmulator, doc, getDocFromServer, getDocsFromServer, getFirestore, serverTimestamp, setDoc } from "firebase/firestore";
import { deleteApp as deleteAdminApp, initializeApp as initializeAdminApp } from "firebase-admin/app";
import { getAuth as getAdminAuth } from "firebase-admin/auth";
import { getFirestore as getAdminDb } from "firebase-admin/firestore";
import { verifySession } from "../src/lib/verifiedSession.ts";
import { manageInvitations, redeemInvitation } from "../src/services/invitations.ts";

test("verification distinguishes unverified address, stale claims and refresh failures", async () => {
  const flags = [];
  const user = {
    emailVerified: true,
    reload: async () => {},
    getIdTokenResult: async (force) => {
      flags.push(force);
      return { claims: { email_verified: force === true } };
    },
  };
  assert.equal(await verifySession(user), "verified");
  assert.deepEqual(flags, [false, true]);
  assert.equal(await verifySession({ ...user, emailVerified: false }), "unverified");
  assert.equal(await verifySession({ ...user, getIdTokenResult: async () => ({ claims: {} }) }), "stale");
  assert.equal(await verifySession({ ...user, reload: async () => { throw new Error(); } }, true), "stale");
});

test("a new account verified in a separate Auth context reads its empty index and joins", { skip: !process.env.FIREBASE_AUTH_EMULATOR_HOST }, async () => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST, "Firestore emulator required");
  const projectId = "demo-agenda-groups";
  const host = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  assert.match(host, /^(localhost|127\.0\.0\.1):\d+$/);
  const [firestoreHost, port] = process.env.FIRESTORE_EMULATOR_HOST.split(":");
  assert.match(firestoreHost, /^(localhost|127\.0\.0\.1)$/);
  const config = { projectId, apiKey: "emulator-key" };
  const original = initializeApp(config, "signup-context");
  const verifyTab = initializeApp(config, "verification-context");
  const ownerTab = initializeApp(config, "owner-context");
  const admin = initializeAdminApp({ projectId }, "verification-test");
  const server = getAdminDb(admin);
  const authServer = getAdminAuth(admin);
  const auth = getAuth(original);
  const separate = getAuth(verifyTab);
  const ownerAuth = getAuth(ownerTab);
  for (const context of [auth, separate, ownerAuth]) connectAuthEmulator(context, `http://${host}`, { disableWarnings: true });
  const db = getFirestore(original);
  connectFirestoreEmulator(db, firestoreHost, Number(port));
  const ownerEmail = "verified-owner@example.test";
  const address = "new-member@example.test";
  const password = "local-emulator-only";
  try {
    const owner = await authServer.createUser({ email: ownerEmail, password, emailVerified: true });
    const { user: existing } = await signInWithEmailAndPassword(ownerAuth, ownerEmail, password);
    assert.equal(await verifySession(existing), "verified");
    const family = server.collection("groups").doc();
    await family.set({ name: "Famille", ownerId: owner.uid });
    await family.collection("members").doc(owner.uid).set({ uid: owner.uid, role: "owner" });
    const invite = await manageInvitations(server, await authServer.verifyIdToken(await existing.getIdToken()), family.id, "create");

    const { user } = await createUserWithEmailAndPassword(auth, address, password);
    const profile = doc(db, "users", user.uid);
    await setDoc(profile, { uid: user.uid, email: address, displayName: "Nouveau membre", avatarUrl: null, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    const memberships = collection(profile, "memberships");
    assert.equal(await verifySession(user), "unverified");
    await assert.rejects(getDocsFromServer(memberships), { code: "permission-denied" });
    await assert.rejects(getDocFromServer(doc(db, "groups", family.id)), { code: "permission-denied" });
    await sendEmailVerification(user);
    const codes = await fetch(`http://${host}/emulator/v1/projects/${projectId}/oobCodes`).then((result) => result.json());
    const link = codes.oobCodes.find((entry) => entry.email === address);
    assert.ok(link);
    await applyActionCode(separate, link.oobCode);
    await user.reload();
    assert.equal(user.emailVerified, true);
    assert.equal((await user.getIdTokenResult()).claims.email_verified, false);
    await assert.rejects(getDocsFromServer(memberships), { code: "permission-denied" });

    assert.equal(await verifySession(user, true), "verified");
    assert.equal((await getDocsFromServer(memberships)).empty, true);
    await assert.rejects(getDocFromServer(doc(db, "groups", family.id)), { code: "permission-denied" });
    const actor = await authServer.verifyIdToken(await user.getIdToken());
    await redeemInvitation(server, actor, invite.token, true);
    assert.equal((await getDocsFromServer(memberships)).docs[0].id, family.id);
    assert.equal((await getDocFromServer(doc(db, "groups", family.id))).data().name, "Famille");
    assert.equal((await getDocsFromServer(collection(db, "groups", family.id, "members"))).size, 2);
    assert.equal((await getDocFromServer(profile)).data().activeGroupId, family.id);
  } finally {
    await Promise.all([deleteApp(original), deleteApp(verifyTab), deleteApp(ownerTab)]);
    await server.terminate();
    await deleteAdminApp(admin);
  }
});
