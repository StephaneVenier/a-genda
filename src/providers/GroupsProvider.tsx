"use client";

import { createContext, useEffect, useState } from "react";
import { collection, doc, onSnapshot, runTransaction, serverTimestamp } from "firebase/firestore";
import { useAuth } from "../hooks/useAuth";
import { getFirebase } from "../lib/firebase";
import type { FamilyGroup, GroupMember, GroupRole } from "../services/groups";

type GroupsState = {
  groups: FamilyGroup[];
  activeGroup: FamilyGroup | null;
  activeGroupId: string | null;
  currentMemberRole: GroupRole | null;
  loading: boolean;
  error: string | null;
  setActiveGroup: (id: string) => Promise<void>;
};

const empty: GroupsState = {
  groups: [], activeGroup: null, activeGroupId: null, currentMemberRole: null,
  loading: false, error: null,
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
  const [groups, setGroups] = useState<FamilyGroup[]>([]);
  const [saved, setSaved] = useState<{ id: string | null; exists: boolean } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const firebase = getFirebase();
    if (!firebase) return;
    const { db } = firebase;
    type Entry = {
      group?: Omit<FamilyGroup, "id" | "members" | "role"> | null;
      members?: GroupMember[];
      failed?: boolean;
      stop: () => void;
    };
    const entries = new Map<string, Entry>();
    let indexFailed = false;
    let profileFailed = false;

    function publish() {
      const visible: FamilyGroup[] = [];
      let pending = false;
      let failed = indexFailed || profileFailed;
      for (const [id, entry] of entries) {
        if (entry.failed) {
          failed = true;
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
      setError(failed ? "Certaines données de groupe sont indisponibles." : null);
    }

    const stopIndex = onSnapshot(collection(db, "users", uid, "memberships"), { includeMetadataChanges: true }, (snapshot) => {
      if (snapshot.metadata.fromCache) return;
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
        const fail = () => {
          entry.failed = true;
          publish();
        };
        const stopGroup = onSnapshot(ref, { includeMetadataChanges: true }, (group) => {
          if (group.metadata.fromCache) return;
          entry.group = group.exists() ? group.data() as Entry["group"] : null;
          publish();
        }, fail);
        const stopMembers = onSnapshot(collection(ref, "members"), { includeMetadataChanges: true }, (members) => {
          if (members.metadata.fromCache) return;
          entry.members = members.docs.map((member) => member.data() as GroupMember);
          publish();
        }, fail);
        entry.stop = () => { stopGroup(); stopMembers(); };
      }
      publish();
    }, () => {
      indexFailed = true;
      for (const entry of entries.values()) entry.stop();
      entries.clear();
      publish();
    });

    const stopProfile = onSnapshot(doc(db, "users", uid), { includeMetadataChanges: true }, (profile) => {
      if (profile.metadata.fromCache) return;
      const id: unknown = profile.data()?.activeGroupId;
      setSaved({ id: typeof id === "string" ? id : null, exists: profile.exists() });
    }, () => {
      profileFailed = true;
      setSaved({ id: null, exists: false });
      setError("Le groupe actif ne peut pas être enregistré dans le profil.");
    });
    return () => {
      stopIndex();
      stopProfile();
      for (const entry of entries.values()) entry.stop();
    };
  }, [uid]);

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
        transaction.update(ref, { activeGroupId, updatedAt: serverTimestamp() });
      }
    }).catch(() => setError("Le groupe actif n’a pas pu être mémorisé."));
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

  return (
    <GroupsContext.Provider value={{
      groups, activeGroup, activeGroupId, currentMemberRole: activeGroup?.role ?? null,
      loading: loading || !saved, error, setActiveGroup,
    }}>
      {children}
    </GroupsContext.Provider>
  );
}
