"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "../../src/hooks/useAuth";

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const { loading, emailVerified, verificationStatus } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  const isPublic = ["/", "/login", "/register", "/invitation"].includes(pathname);

  useEffect(() => {
    if (!isPublic && !loading && !emailVerified) router.replace("/login");
  }, [emailVerified, isPublic, loading, router]);

  if (!isPublic && (loading || !emailVerified)) {
    return (
      <main className="flex min-h-[70vh] items-center justify-center px-4">
        <div role="status" className="glass-card rounded-3xl px-6 py-4 text-sm font-semibold text-slate-600">
          {loading ? "Vérification de la session…" : verificationStatus === "stale"
            ? "Session à actualiser. Redirection vers Connexion…"
            : verificationStatus === "unverified"
              ? "Adresse e-mail à vérifier. Redirection vers Connexion…"
              : "Redirection vers Connexion…"}
        </div>
      </main>
    );
  }

  return <>{children}</>;
}
