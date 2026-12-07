"use client";

import { createContext, useEffect, useState } from "react";
import { collection, doc, getDocFromServer, runTransaction, serverTimestamp } from "firebase/firestore";
import { FirebaseError } from "firebase/app";
import { useAuth } from "../hooks/useAuth";
import { getFirebase } from "../lib/firebase";
import type { FamilyGroup, GroupMember, GroupRole } from "../services/groups";
import { watchGroupCollection, watchGroupDocument } from "../services/groupSnapshots";

function groupError(step: string, error: unknown) {
  const code = error instanceof FirebaseError ? error.code : "unknown";
  return code === "permission-denied"
    ? `${step} : Firestore a refusé l’accès (permission-denied).`
    : `${step} : opération impossible (${code}).`;
}

type GroupsState = {
  groups: FamilyGroup[];
  activeGroup: FamilyGroup | null;
  activeGroupId: string | null;
  currentMemberRole: GroupRole | null;
  loading: boolean;
  error: string | null;
  retry: () => void;
  setActiveGroup: (id: string) => Promise<void>;
};

const empty: GroupsState = {
  groups: [], activeGroup: null, activeGroupId: null, currentMemberRole: null,
  loading: false, error: null,
  retry: () => {},
  setActiveGroup: async () => { throw new Error("No group session"); },
};

export const GroupsContext = createContext<GroupsState>(empty);

export function GroupsProvider({ children }: { children: React.ReactNode }) {
  const { user, emailVerified } = useAuth();
  return emailVerified && user
    ? <GroupSession key={user.uid} uid={user.uid}>{children}</GroupSession>
    : <GroupsContext.Provider value={empty}>{children}</GroupsContext.Provider>;
}

function GroupSession({ uid, children }: { uid: string; children: React.ReactNode }) {
  const { refreshVerification } = useAuth();
  const [groups, setGroups] = useState<FamilyGroup[]>([]);
  const [saved, setSaved] = useState<{ id: string | null; exists: boolean } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const firebase = getFirebase();
    if (!firebase) return;
    const { db } = firebase;
    type Entry = {
      group?: Omit<FamilyGroup, "id" | "members" | "role"> | null;
      members?: GroupMember[];
      error?: string;
      stop: () => void;
    };
    const entries = new Map<string, Entry>();
    let indexError: string | null = null;
    let profileError: string | null = null;
    let indexReady = false;

    function publish() {
      const visible: FamilyGroup[] = [];
      let pending = !indexReady;
      let failure = indexError ?? profileError;
      for (const [id, entry] of entries) {
        if (entry.error) {
          failure ??= entry.error;
          continue;
        }
        if (entry.group === undefined || !entry.members) {
          pending = true;
          continue;
        }
        const role = entry.members.find((member) => member.uid === uid)?.role;
        if (entry.group && role) visible.push({ ...entry.group, id, members: entry.members, role });
      }
      setGroups(visible.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)));
      setLoading(pending);
      setError(failure);
    }

    const stopIndex = watchGroupCollection(collection(db, "users", uid, "memberships"), (snapshot) => {
      indexReady = true;
      const ids = new Set(snapshot.docs.map((item) => item.id));
      for (const [id, entry] of entries) {
        if (!ids.has(id)) {
          entry.stop();
          entries.delete(id);
        }
      }
      for (const id of ids) {
        if (entries.has(id)) continue;
        const entry: Entry = { stop: () => {} };
        entries.set(id, entry);
        const ref = doc(db, "groups", id);
        const fail = async (step: string, error: unknown) => {
          entry.stop();
          entry.group = null;
          entry.members = [];
          publish();
          if (error instanceof FirebaseError && error.code === "permission-denied") {
            // A revocation can reach the group listeners before the private index listener.
            const index = await getDocFromServer(doc(db, "users", uid, "memberships", id)).catch(() => null);
            if (index && !index.exists()) return;
          }
          if (entries.get(id) !== entry) return;
          entry.error = groupError(step, error);
          publish();
        };
        const stopGroup = watchGroupDocument(ref, (group) => {
          entry.group = group.exists() ? group.data() as Entry["group"] : null;
          publish();
        }, (error) => fail("Lecture du groupe", error));
        const stopMembers = watchGroupCollection(collection(ref, "members"), (members) => {
          entry.members = members.docs.map((member) => member.data() as GroupMember);
          publish();
        }, (error) => fail("Lecture des membres", error));
        entry.stop = () => { stopGroup(); stopMembers(); };
      }
      publish();
    }, (error) => {
      indexReady = true;
      indexError = groupError("Lecture de vos appartenances", error);
      for (const entry of entries.values()) entry.stop();
      entries.clear();
      publish();
    });

    const stopProfile = watchGroupDocument(doc(db, "users", uid), (profile) => {
      const id: unknown = profile.data()?.activeGroupId;
      setSaved({ id: typeof id === "string" ? id : null, exists: profile.exists() });
    }, (error) => {
      profileError = groupError("Lecture du groupe actif dans votre profil", error);
      setSaved({ id: null, exists: false });
      publish();
    });
    return () => {
      stopIndex();
      stopProfile();
      for (const entry of entries.values()) entry.stop();
      entries.clear();
    };
  }, [attempt, uid]);

  const activeGroup = groups.find((group) => group.id === saved?.id) ?? groups[0] ?? null;
  const activeGroupId = activeGroup?.id ?? null;

  useEffect(() => {
    const firebase = getFirebase();
    if (!firebase || loading || error || !saved?.exists || saved.id === activeGroupId) return;
    // Keep an explicit selection made in another tab while this fallback was pending.
    const ref = doc(firebase.db, "users", uid);
    void runTransaction(firebase.db, async (transaction) => {
      const current = await transaction.get(ref);
      if (current.exists() && (current.data().activeGroupId ?? null) === saved.id) {
        if (saved.id && (await transaction.get(doc(ref, "memberships", saved.id))).exists()) return;
        transaction.update(ref, { activeGroupId, updatedAt: serverTimestamp() });
      }
    }).then(() => setSelectionError(null)).catch((error: unknown) => {
      setSelectionError(groupError("Enregistrement du groupe actif", error));
    });
  }, [activeGroupId, error, loading, saved, uid]);

  async function setActiveGroup(id: string) {
    const firebase = getFirebase();
    if (!firebase || !saved?.exists || !groups.some((group) => group.id === id)) {
      throw new Error("Group unavailable");
    }
    await runTransaction(firebase.db, async (transaction) => {
      const ref = doc(firebase.db, "users", uid);
      const current = await transaction.get(ref);
      if (current.data()?.activeGroupId !== id) {
        transaction.update(ref, { activeGroupId: id, updatedAt: serverTimestamp() });
      }
    });
  }

  async function retry() {
    setLoading(true);
    setError(null);
    setSelectionError(null);
    if (await refreshVerification() === "verified") setAttempt((value) => value + 1);
  }

  return (
    <GroupsContext.Provider value={{
      groups, activeGroup, activeGroupId, currentMemberRole: activeGroup?.role ?? null,
      loading: loading || (!saved && !error), error: error ?? selectionError, setActiveGroup, retry,
    }}>
      {children}
    </GroupsContext.Provider>
  );
}
