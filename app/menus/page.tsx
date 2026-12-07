"use client";

import Link from "next/link";
import { PageHeader } from "../_components/page-header";
import { useAuth } from "../../src/hooks/useAuth";
import { useGroups } from "../../src/hooks/useGroups";
import { MealPlanner } from "./meal-planner";

export default function MenusPage() {
  const { activeGroup, loading, error } = useGroups();
  const { user, emailVerified } = useAuth();
  if (activeGroup && user && emailVerified) {
    return <MealPlanner key={user.uid + ":" + activeGroup.id} groupId={activeGroup.id} groupName={activeGroup.name} user={user} />;
  }
  return <main className="space-y-3 p-4">
    <PageHeader title="Menus de la semaine" subtitle="Le planning partagé de votre famille" />
    <section className="glass-card p-4">
      {loading ? <p role="status">Chargement des groupes…</p> : error ? <p role="alert">{error}</p> :
        <Link href="/groupes" className="inline-flex min-h-11 items-center font-semibold text-violet-800">Sélectionner ou créer un groupe</Link>}
    </section>
  </main>;
}
