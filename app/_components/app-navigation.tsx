"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { GroupSelector } from "./group-selector";

const navItems = ["Accueil", "Agenda", "Menus", "Courses", "Ménage", "Groupes", "Profil"];
const navMap: Record<string, string> = {
  Accueil: "/",
  Agenda: "/agenda",
  Menus: "/menus",
  Courses: "/courses",
  Ménage: "/menage",
  Groupes: "/groupes",
  Profil: "/profil",
};

export function AppNavigation() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, emailVerified, profile, isProfileReady, signOut } = useAuth();
  const [signOutError, setSignOutError] = useState(false);
  const displayName = profile?.displayName || user?.displayName || "Mon compte";
  const email = profile?.email ?? user?.email ?? "";
  const profileHref = emailVerified ? "/profil" : "/login";
  const profileStatus = emailVerified ? "Profil à initialiser" : "E-mail à vérifier";
  const profileLabel = emailVerified ? "Profil" : "Vérifier mon e-mail";

  const handleSignOut = async () => {
    setSignOutError(false);
    try {
      await signOut();
      router.replace("/");
    } catch {
      setSignOutError(true);
    }
  };

  return (
    <>
      <aside className="hidden lg:flex lg:flex-col">
        <div className="glass-card flex h-full flex-col p-5">
          <div>
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-violet-100 text-lg">🏠</div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.24em] text-violet-500">A-Genda</p>
                <h1 className="text-2xl font-bold tracking-tight text-slate-900">A-Genda</h1>
              </div>
            </div>

            <div className="mt-6 rounded-3xl bg-violet-50 px-4 py-3">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-violet-500">Compte</p>
              {user ? (
                <div className="mt-2 space-y-3 rounded-2xl bg-white px-3 py-3 shadow-sm">
                  <div className="flex items-center gap-3">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-violet-100 text-xs font-bold text-violet-700">
                      {(displayName || email || "AG").slice(0, 2).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-800">{displayName}</p>
                      <p className="truncate text-xs text-slate-500">{email}</p>
                    </div>
                  </div>
                  {!isProfileReady ? (
                    <span className="inline-flex w-fit rounded-full bg-amber-100 px-3 py-1 text-[11px] font-semibold text-amber-700">
                      {profileStatus}
                    </span>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    <Link href={profileHref} className="rounded-full bg-violet-600 px-3 py-2 text-xs font-semibold text-white shadow-sm">
                      {profileLabel}
                    </Link>
                    <button
                      onClick={handleSignOut}
                      className="rounded-full bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm"
                    >
                      Déconnexion
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-2 space-y-2">
                  <div className="flex gap-2">
                  <Link href="/login" className="rounded-full bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm">
                    Connexion
                  </Link>
                  <Link href="/register" className="rounded-full bg-violet-600 px-3 py-2 text-sm font-semibold text-white shadow-sm">
                    Inscription
                  </Link>
                  </div>
                  <p className="text-xs text-slate-500">Accédez à votre compte ou créez-en un pour synchroniser la famille.</p>
                </div>
              )}
              {signOutError ? <p role="alert" className="mt-2 text-xs text-rose-700">Déconnexion impossible. Réessayez.</p> : null}
            </div>
          </div>

          <div className="mt-4"><GroupSelector /></div>
          <nav className="mt-6 space-y-1.5">
            {navItems.map((item) => {
              const href = navMap[item];
              const active = pathname === href || (item === "Accueil" && pathname === "/");
              return (
                <Link
                  key={item}
                  href={href}
                  className={[
                    "flex items-center gap-3 rounded-2xl px-4 py-3 text-sm font-medium transition duration-200",
                    active
                      ? "bg-violet-100 text-violet-800 ring-1 ring-violet-200 shadow-sm"
                      : "text-slate-600 hover:-translate-y-0.5 hover:bg-slate-50 hover:text-slate-900 hover:shadow-sm",
                  ].join(" ")}
                >
                  <span className={["h-2.5 w-2.5 rounded-full", active ? "bg-violet-600" : "bg-violet-300"].join(" ")} />
                  {item}
                </Link>
              );
            })}
          </nav>

          <div className="mt-auto pt-6">
            <div className="rounded-3xl bg-violet-50 p-4">
              {user ? (
                <>
                  <div className="flex items-center gap-3">
                    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-violet-600 text-sm font-bold text-white shadow-sm">
                      {(displayName || email || "AG").slice(0, 2).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900">{displayName}</p>
                      <p className="truncate text-xs text-slate-500">{email}</p>
                    </div>
                  </div>
                  {!isProfileReady ? (
                    <span className="inline-flex w-fit rounded-full bg-amber-100 px-3 py-1 text-[11px] font-semibold text-amber-700">
                      {profileStatus}
                    </span>
                  ) : null}

                  <div className="mt-4 flex flex-wrap gap-2">
                    <Link
                      href={profileHref}
                      className="rounded-full bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm"
                    >
                      {profileLabel}
                    </Link>
                    <button
                      onClick={handleSignOut}
                      className="rounded-full bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm"
                    >
                      Déconnexion
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-sm font-semibold text-slate-800">Connexion</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Accédez à votre compte ou créez-en un pour synchroniser la famille.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Link
                      href="/login"
                      className="rounded-full bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm"
                    >
                      Connexion
                    </Link>
                    <Link
                      href="/register"
                      className="rounded-full bg-violet-600 px-3 py-2 text-xs font-semibold text-white shadow-sm"
                    >
                      Créer un compte
                    </Link>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </aside>

      <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-white/70 bg-white/92 px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 backdrop-blur-xl lg:hidden">
        <div className="mx-auto grid max-w-3xl gap-2">
          <div className="grid grid-cols-5 items-end gap-1">
            {navItems.slice(0, 5).map((item) => {
              const href = navMap[item];
              const active = pathname === href || (item === "Accueil" && pathname === "/");
              return (
                <Link
                  key={item}
                  href={href}
                  className={[
                    "flex flex-col items-center justify-end rounded-2xl px-2 py-2 text-[11px] font-medium transition duration-200",
                    active
                      ? "bg-violet-100 text-violet-800 ring-1 ring-violet-200 shadow-sm"
                      : "text-slate-500 hover:-translate-y-0.5 hover:bg-slate-50 hover:text-slate-900",
                  ].join(" ")}
                >
                  <span className={["mb-1 h-2 w-2 rounded-full", active ? "bg-violet-600" : "bg-violet-300"].join(" ")} />
                  {item}
                </Link>
              );
            })}
          </div>

          {user ? (
            <div className="grid grid-cols-2 gap-2 px-1">
              <Link href={profileHref} className="rounded-2xl bg-violet-100 px-3 py-3 text-center text-xs font-semibold text-violet-800 ring-1 ring-violet-200">
                {profileLabel}
              </Link>
              <button
                onClick={handleSignOut}
                className="rounded-2xl bg-slate-100 px-3 py-3 text-xs font-semibold text-slate-700"
              >
                Déconnexion
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2 px-1">
              <Link href="/login" className="rounded-2xl bg-white px-3 py-3 text-center text-xs font-semibold text-slate-700 shadow-sm ring-1 ring-slate-100">
                Connexion
              </Link>
              <Link href="/register" className="rounded-2xl bg-violet-600 px-3 py-3 text-center text-xs font-semibold text-white shadow-sm">
                Créer un compte
              </Link>
            </div>
          )}

          <div className="mx-1 rounded-3xl bg-violet-50 px-4 py-3 shadow-sm">
            {user ? (
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-violet-600 text-xs font-bold text-white">
                  {(displayName || email || "AG").slice(0, 2).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-900">{displayName}</p>
                  <p className="truncate text-xs text-slate-500">{email}</p>
                </div>
                <Link
                  href={profileHref}
                  className="rounded-full bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm"
                >
                  {profileLabel}
                </Link>
                {!isProfileReady ? (
                  <span className="rounded-full bg-amber-100 px-3 py-2 text-[11px] font-semibold text-amber-700">
                    {profileStatus}
                  </span>
                ) : null}
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-violet-500">Connexion</p>
                  <p className="text-[11px] text-slate-500">Accès compte et inscription</p>
                </div>
                <div className="flex gap-2">
                  <Link href="/login" className="rounded-full bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm">
                    Connexion
                  </Link>
                  <Link href="/register" className="rounded-full bg-violet-600 px-3 py-2 text-xs font-semibold text-white shadow-sm">
                    Créer un compte
                  </Link>
                </div>
              </div>
            )}
          </div>
          {signOutError ? <p role="alert" className="text-center text-xs text-rose-700">Déconnexion impossible. Réessayez.</p> : null}
        </div>
      </nav>
    </>
  );
}
