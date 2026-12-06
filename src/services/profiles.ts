import type { User } from "firebase/auth";
import { doc, getDocFromServer, runTransaction, serverTimestamp } from "firebase/firestore";
import type { Firestore, Timestamp } from "firebase/firestore";

export type UserProfile = {
  uid: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
};

export async function ensureProfile(db: Firestore, user: User): Promise<UserProfile> {
  const ref = doc(db, "users", user.uid);
  if (!user.email) throw new Error("Missing Firebase email");
  const email = user.email;

  const existing = await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (snapshot.exists()) return snapshot.data() as UserProfile;

    transaction.set(ref, {
      uid: user.uid,
      email,
      displayName: user.displayName || email.split("@")[0],
      avatarUrl: user.photoURL,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return null;
  });

  if (existing) return existing;
  const created = await getDocFromServer(ref);
  if (!created.exists()) throw new Error("Firebase profile unavailable");
  return created.data() as UserProfile;
}
