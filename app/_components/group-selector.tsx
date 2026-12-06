"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { useGroups } from "../../src/hooks/useGroups";
import { groupIcons } from "../../src/services/groups";

export function GroupSelector({ compact = false }: { compact?: boolean }) {
  const router = useRouter();
  const { emailVerified } = useAuth();
  const { groups, activeGroupId, loading, setActiveGroup } = useGroups();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  if (!emailVerified) return null;

  return (
    <div className={compact ? "min-w-0 text-sm text-violet-900" : "rounded-2xl bg-violet-50 px-3 py-2 text-sm text-violet-900"}>
      {loading ? <span role="status">Chargement des groupes…</span> : groups.length === 0 ? (
        <Link href="/groupes?create=1" className="inline-flex min-h-11 items-center rounded-xl bg-violet-50 px-2 font-semibold">Créer un groupe</Link>
      ) : (
        <label className="block min-w-0">
          <span className={compact ? "sr-only" : "text-xs font-semibold"}>Groupe actif</span>
          <select
            className={`block min-h-11 w-full min-w-0 truncate rounded-xl px-2 py-2 ${compact ? "bg-violet-50" : "mt-1 bg-white"}`}
            value={activeGroupId ?? ""}
            disabled={saving}
            onChange={async (event) => {
              const { value } = event.target;
              if (value === "manage") {
                router.push("/groupes");
                return;
              }
              setSaving(true);
              setFailed(false);
              try {
                await setActiveGroup(value);
              } catch {
                setFailed(true);
              } finally {
                setSaving(false);
              }
            }}
          >
            {groups.map((group) => (
              <option key={group.id} value={group.id}>{groupIcons[group.icon]} {group.name}</option>
            ))}
            <option value="manage">Gérer mes groupes</option>
          </select>
        </label>
      )}
      {failed ? <p role="alert" className="mt-1 text-xs text-rose-700">Sélection impossible.</p> : null}
    </div>
  );
}
