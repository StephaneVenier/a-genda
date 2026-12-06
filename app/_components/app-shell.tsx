"use client";

import { AuthProvider } from "../../src/providers/AuthProvider";
import { AuthGuard } from "./auth-guard";
import { AppNavigation } from "./app-navigation";
import { GroupsProvider } from "../../src/providers/GroupsProvider";
import { GroupSelector } from "./group-selector";
import { usePathname } from "next/navigation";

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isDemoModule = ["/agenda", "/menus", "/courses", "/menage"].includes(pathname);
  return (
    <AuthProvider>
      <AuthGuard>
        <GroupsProvider>
          <div className="min-h-screen lg:grid lg:grid-cols-[220px_minmax(0,1fr)]">
            <AppNavigation />
            <div className="min-w-0 pb-[calc(11rem+env(safe-area-inset-bottom))] lg:pb-0">
              <div className="px-4 pt-3 lg:hidden"><GroupSelector /></div>
              {isDemoModule ? (
                <p className="mx-4 mt-4 rounded-2xl bg-violet-50 px-4 py-2 text-sm text-violet-900 sm:mx-6 lg:mx-8">
                  Données de démonstration, indépendantes du groupe actif.
                </p>
              ) : null}
              {children}
            </div>
          </div>
        </GroupsProvider>
      </AuthGuard>
    </AuthProvider>
  );
}
