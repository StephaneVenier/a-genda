"use client";

import Link from "next/link";
import { PageHeader } from "../_components/page-header";
import { useGroups } from "../../src/hooks/useGroups";
import { Calendar } from "./calendar";

export default function AgendaPage() {
  const { activeGroup, loading, error } = useGroups();
  if (activeGroup) return <Calendar key={activeGroup.id} group={activeGroup} />;
  return <main className="space-y-3 p-4">
    <PageHeader title="Agenda" subtitle="Le calendrier partagé de votre famille" />
    <section className="glass-card p-4">
      {loading ? <p role="status">Chargement des groupes…</p> : error ? <p role="alert">{error}</p> : (
        <Link href="/groupes" className="inline-flex min-h-11 items-center font-semibold text-violet-800">Sélectionner ou créer un groupe</Link>
      )}
    </section>
  </main>;
}
