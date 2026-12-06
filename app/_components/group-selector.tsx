"use client";

import Link from "next/link";
import { useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { useGroups } from "../../src/hooks/useGroups";
import { groupIcons } from "../../src/services/groups";

export function GroupSelector() {
  const { emailVerified } = useAuth();
  const { groups, activeGroupId, loading, setActiveGroup } = useGroups();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  if (!emailVerified) return null;

  return (
    <div className="rounded-2xl bg-violet-50 px-3 py-2 text-sm text-violet-900">
      {loading ? <span role="status">Chargement des groupes…</span> : groups.length === 0 ? (
        <Link href="/groupes" className="font-semibold underline">Mes groupes</Link>
      ) : (
        <label className="block min-w-0">
          <span className="text-xs font-semibold">Groupe actif</span>
          <select
            className="mt-1 block w-full min-w-0 rounded-xl bg-white px-2 py-2"
            value={activeGroupId ?? ""}
            disabled={saving}
            onChange={async (event) => {
              setSaving(true);
              setFailed(false);
              try {
                await setActiveGroup(event.target.value);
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
          </select>
        </label>
      )}
      {failed ? <p role="alert" className="mt-1 text-xs text-rose-700">Sélection impossible.</p> : null}
    </div>
  );
}
