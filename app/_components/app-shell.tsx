"use client";

import { AuthProvider } from "../../src/providers/AuthProvider";
import { AuthGuard } from "./auth-guard";
import { AppNavigation } from "./app-navigation";
import { GroupsProvider } from "../../src/providers/GroupsProvider";
import { usePathname } from "next/navigation";
import { MobileViewport } from "./mobile-viewport";

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isDemoModule = ["/agenda", "/menus", "/courses", "/menage"].includes(pathname);
  return (
    <AuthProvider>
      <MobileViewport />
      <AuthGuard>
        <GroupsProvider>
          <div className="min-h-screen lg:grid lg:grid-cols-[220px_minmax(0,1fr)]">
            <AppNavigation />
            <div className="app-content min-w-0">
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
