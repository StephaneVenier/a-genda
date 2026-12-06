"use client";

import { createContext, useContext, useEffect, useEffectEvent, useRef, useState } from "react";
import { onIdTokenChanged, signOut as firebaseSignOut } from "firebase/auth";
import type { User } from "firebase/auth";
import { getFirebase } from "../lib/firebase";
import { ensureProfile } from "../services/profiles";
import type { UserProfile } from "../services/profiles";
import { verifySession } from "../lib/verifiedSession";
import type { VerificationStatus } from "../lib/verifiedSession";

type AuthContextValue = {
  user: User | null;
  emailVerified: boolean;
  verificationStatus: VerificationStatus;
  refreshVerification: () => Promise<VerificationStatus>;
  profile: UserProfile | null;
  loading: boolean;
  profileLoading: boolean;
  isProfileReady: boolean;
  repairProfile: () => void;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<{ user: User | null; status: VerificationStatus }>({
    user: null,
    status: "signed-out",
  });
  const { user, status: verificationStatus } = session;
  const emailVerified = verificationStatus === "verified";
  const pending = useRef<{ user: User; forced: boolean; work: Promise<VerificationStatus> } | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileAttempt, setProfileAttempt] = useState(0);

  function synchronize(currentUser: User, refresh: boolean): Promise<VerificationStatus> {
    const previous = pending.current;
    if (previous?.user === currentUser) {
      if (!refresh || previous.forced) return previous.work;
      return previous.work.then(() => synchronize(currentUser, true));
    }
    const work = verifySession(currentUser, refresh).then((status): VerificationStatus => {
      if (getFirebase()?.auth.currentUser !== currentUser) return "signed-out";
      setSession({ user: currentUser, status });
      setLoading(false);
      return status;
    }).finally(() => {
      if (pending.current?.work === work) pending.current = null;
    });
    pending.current = { user: currentUser, forced: refresh, work };
    return work;
  }

  function refreshVerification() {
    const currentUser = getFirebase()?.auth.currentUser;
    return currentUser ? synchronize(currentUser, true) : Promise.resolve("signed-out" as const);
  }

  const updateSession = useEffectEvent((currentUser: User | null) => {
    if (currentUser) {
      void synchronize(currentUser, false);
    } else {
      pending.current = null;
      setSession({ user: null, status: "signed-out" });
      setLoading(false);
    }
  });

  const onReturn = useEffectEvent(() => {
    if (document.visibilityState === "visible" && getFirebase()?.auth.currentUser && !emailVerified) {
      void refreshVerification();
    }
  });

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;

    // Defer initialization to the browser, including during prerendering.
    void Promise.resolve().then(() => {
      if (!active) return;
      const firebase = getFirebase();
      if (!firebase) {
        setLoading(false);
        return;
      }

      unsubscribe = onIdTokenChanged(firebase.auth, (currentUser) => {
        if (active) updateSession(currentUser);
      });
    }).catch(() => {
      if (active) setLoading(false);
    });

    const resume = () => onReturn();
    window.addEventListener("focus", resume);
    window.addEventListener("pageshow", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      active = false;
      unsubscribe?.();
      window.removeEventListener("focus", resume);
      window.removeEventListener("pageshow", resume);
      document.removeEventListener("visibilitychange", resume);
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
      verificationStatus,
      refreshVerification,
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
