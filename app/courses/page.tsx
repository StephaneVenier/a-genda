"use client";

import Link from "next/link";
import { PageHeader } from "../_components/page-header";
import { useAuth } from "../../src/hooks/useAuth";
import { useGroups } from "../../src/hooks/useGroups";
import { ShoppingList } from "./shopping-list";

export default function CoursesPage() {
  const { activeGroup, loading, error } = useGroups();
  const { user, emailVerified } = useAuth();
  if (activeGroup && user && emailVerified) {
    return <ShoppingList key={user.uid + ":" + activeGroup.id} groupId={activeGroup.id} groupName={activeGroup.name} user={user} />;
  }
  return <main className="space-y-3 p-4">
    <PageHeader title="Liste de courses" subtitle="La liste partagée de votre famille" />
    <section className="glass-card p-4">
      {loading ? <p role="status">Chargement des groupes…</p> : error ? <p role="alert">{error}</p> :
        <Link href="/groupes" className="inline-flex min-h-11 items-center font-semibold text-violet-800">Sélectionner ou créer un groupe</Link>}
    </section>
  </main>;
}
