"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { GroupSelector } from "./group-selector";

const icons = {
  home: "m3 10 9-7 9 7v10H3z M9 20v-6h6v6",
  calendar: "M4 5h16v16H4z M8 3v4 M16 3v4 M4 10h16",
  meals: "M4 3v5a3 3 0 0 0 6 0V3 M7 3v18 M20 3c-3 2-4 5-4 10h4 M20 3v18",
  cart: "M2 3h3l3 12h11l3-9H6 M9 20h.01 M18 20h.01",
  more: "M5 12h.01 M12 12h.01 M19 12h.01",
};
const tabs = [
  { href: "/", label: "Accueil", icon: "home" },
  { href: "/agenda", label: "Agenda", icon: "calendar" },
  { href: "/menus", label: "Menus", icon: "meals" },
  { href: "/courses", label: "Courses", icon: "cart" },
] as const;
const links = [
  { href: "/menage", label: "Ménage" },
  { href: "/groupes", label: "Groupes" },
  { href: "/profil", label: "Mon profil" },
];

function Icon({ name }: { name: keyof typeof icons }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor"
    strokeWidth={name === "more" ? 3.5 : 1.8} strokeLinecap="round" strokeLinejoin="round"><path d={icons[name]} /></svg>;
}

export function MobileNavigation({ onSignOut, signOutError }: { onSignOut: () => Promise<boolean>; signOutError: boolean }) {
  const { user, profile, emailVerified } = useAuth();
  const pathname = usePathname();
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 64rem)");
    function closeOnDesktop() {
      if (desktop.matches) dialog.current?.close();
    }
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);
  const moreActive = open || links.some(({ href }) => href === pathname);
  const initials = (profile?.displayName || user?.displayName || user?.email || "AG").trim().slice(0, 2).toUpperCase();
  const tabClass = (active: boolean) => `flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-semibold focus-visible:outline-2 focus-visible:outline-violet-600 ${active ? "bg-violet-100 text-violet-900" : "text-slate-600"}`;
  const row = "flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-slate-700 hover:bg-violet-50 aria-[current=page]:bg-violet-100 aria-[current=page]:text-violet-900";

  return (
    <>
      <header className="mobile-header lg:hidden">
        <Link href="/" className="flex min-h-11 shrink-0 items-center gap-1.5 font-bold text-violet-900">
          <Icon name="home" /> A-Genda
        </Link>
        <div className="min-w-0 flex-1"><GroupSelector compact /></div>
        <Link href={emailVerified ? "/profil" : "/login"} aria-label={user && emailVerified ? "Mon profil" : "Connexion"}
          className="grid size-11 shrink-0 place-items-center rounded-full bg-violet-100 text-xs font-bold text-violet-900">
          {user ? initials : <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-5"><circle cx="12" cy="8" r="3" /><path d="M5 21v-2a7 7 0 0 1 14 0v2" /></svg>}
        </Link>
      </header>
      <nav aria-label="Navigation mobile" className="mobile-nav lg:hidden">
        <div className="mx-auto grid h-16 max-w-3xl grid-cols-5 gap-1 py-1">
          {tabs.map(({ href, label, icon }) => (
            <Link href={href} key={href} aria-current={pathname === href ? "page" : undefined} className={tabClass(pathname === href)}>
              <Icon name={icon} /><span>{label}</span>
            </Link>
          ))}
          <button type="button" className={tabClass(moreActive)} aria-expanded={open} aria-haspopup="dialog" aria-controls="mobile-more"
            aria-current={!open && moreActive ? "true" : undefined}
            onClick={() => { dialog.current?.showModal(); setOpen(true); }}>
            <Icon name="more" /><span>Plus</span>
          </button>
        </div>
      </nav>
      <dialog id="mobile-more" ref={dialog} onClose={() => setOpen(false)} aria-labelledby="mobile-more-title" className="mobile-sheet lg:hidden">
        <div className="mb-1 flex items-center justify-between gap-2">
          <h2 id="mobile-more-title" className="text-lg font-semibold">Plus</h2>
          <button type="button" className="min-h-11 rounded-xl bg-violet-50 px-3 text-sm font-semibold text-violet-800" onClick={() => dialog.current?.close()}>Fermer</button>
        </div>
        {links.map(({ href, label }) => (
          <Link className={row} key={href} href={href} aria-current={pathname === href ? "page" : undefined} onClick={() => dialog.current?.close()}>{label}</Link>
        ))}
        {user ? (
          <button type="button" className={`${row} w-full text-rose-800`} onClick={async () => {
            if (await onSignOut()) dialog.current?.close();
          }}>Déconnexion</button>
        ) : (
          <div className="mt-1 flex flex-wrap gap-1 border-t border-violet-100 pt-1">
            <Link href="/login" className={row} onClick={() => dialog.current?.close()}>Connexion</Link>
            <Link href="/register" className={row} onClick={() => dialog.current?.close()}>Créer un compte</Link>
          </div>
        )}
        {signOutError && user ? <p role="alert" className="px-3 text-sm text-rose-800">Déconnexion impossible. Réessayez.</p> : null}
      </dialog>
    </>
  );
}
