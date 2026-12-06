"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { onAuthStateChanged, onIdTokenChanged, signOut as firebaseSignOut } from "firebase/auth";
import type { User } from "firebase/auth";
import { getFirebase } from "../lib/firebase";
import { ensureProfile } from "../services/profiles";
import type { UserProfile } from "../services/profiles";

type AuthContextValue = {
  user: User | null;
  emailVerified: boolean;
  profile: UserProfile | null;
  loading: boolean;
  profileLoading: boolean;
  isProfileReady: boolean;
  repairProfile: () => void;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<{ user: User | null; emailVerified: boolean }>({
    user: null,
    emailVerified: false,
  });
  const { user, emailVerified } = session;
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileAttempt, setProfileAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    let unsubscribeToken: (() => void) | undefined;

    // Defer initialization to the browser, including during prerendering.
    void Promise.resolve().then(() => {
      if (!active) return;
      const firebase = getFirebase();
      if (!firebase) {
        setLoading(false);
        return;
      }

      const updateSession = (currentUser: User | null) => {
        setSession({ user: currentUser, emailVerified: Boolean(currentUser?.emailVerified) });
      };
      unsubscribe = onAuthStateChanged(firebase.auth, (currentUser) => {
        updateSession(currentUser);
        setLoading(false);
      });
      // Verification can change the token while the signed-in UID stays the same.
      unsubscribeToken = onIdTokenChanged(firebase.auth, updateSession);
    }).catch(() => {
      if (active) setLoading(false);
    });

    return () => {
      active = false;
      unsubscribe?.();
      unsubscribeToken?.();
    };
  }, []);

  const verifiedUser = emailVerified ? user : null;

  useEffect(() => {
    if (!verifiedUser) return;
    let active = true;

    void Promise.resolve().then(async () => {
      if (!active) return;
      setProfileLoading(true);
      const firebase = getFirebase();
      if (firebase) {
        const result = await ensureProfile(firebase.db, verifiedUser);
        if (active) setProfile(result);
      }
    }).catch(() => {
      if (active) setProfile(null);
    }).finally(() => {
      if (active) setProfileLoading(false);
    });

    return () => { active = false; };
  }, [verifiedUser, profileAttempt]);

  const currentProfile = verifiedUser && profile?.uid === verifiedUser.uid ? profile : null;

  return (
    <AuthContext.Provider value={{
      user,
      emailVerified,
      profile: currentProfile,
      loading,
      profileLoading: Boolean(verifiedUser && profileLoading),
      isProfileReady: Boolean(currentProfile),
      repairProfile: () => setProfileAttempt((attempt) => attempt + 1),
      signOut: async () => {
        const firebase = getFirebase();
        if (firebase) await firebaseSignOut(firebase.auth);
        setProfile(null);
      },
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuthContext() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuthContext must be used within AuthProvider");
  return value;
}
