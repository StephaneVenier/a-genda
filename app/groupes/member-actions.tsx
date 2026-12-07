"use client";

import { useRef, useState } from "react";
import type { User } from "firebase/auth";
import { requestMemberAction } from "../../src/services/groups";
import type { FamilyGroup, GroupMember } from "../../src/services/groups";
import type { MemberAction } from "../../src/services/groupAdministration";

const labels: Record<MemberAction, string> = {
  promote: "Nommer administrateur",
  demote: "Rétrograder en membre",
  remove: "Retirer du groupe",
  leave: "Quitter le groupe",
  transfer: "Transférer la propriété",
};

function availableActions(group: FamilyGroup, member: GroupMember, uid: string): MemberAction[] {
  if (member.uid === uid) return group.role === "owner" ? [] : ["leave"];
  if (member.role === "owner") return [];
  if (group.role === "owner") return [member.role === "admin" ? "demote" : "promote", "transfer", "remove"];
  return group.role === "admin" && member.role === "member" ? ["remove"] : [];
}

export function MemberActions({ group, member, user, onSuccess }: {
  group: FamilyGroup; member: GroupMember; user: User; onSuccess: (message: string) => void;
}) {
  const actions = availableActions(group, member, user.uid);
  const [action, setAction] = useState<MemberAction>("remove");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const menu = useRef<HTMLDetailsElement>(null);
  const titleId = `member-action-${member.uid}`;
  if (!actions.length) return null;

  return (
    <>
      <details ref={menu} className="w-full sm:w-auto">
        <summary className="flex min-h-11 cursor-pointer items-center rounded-xl bg-white px-3 text-sm font-semibold text-violet-800" aria-label={`Actions pour ${member.displayName}`}>
          Actions
        </summary>
        <div className="mt-1 grid gap-1">
          {actions.map((option) => (
            <button key={option} type="button" className="min-h-11 rounded-xl bg-white px-3 text-left text-sm text-violet-900" onClick={() => {
              setAction(option);
              setError("");
              dialog.current?.showModal();
            }}>{labels[option]}</button>
          ))}
        </div>
      </details>
      <dialog ref={dialog} aria-labelledby={titleId} onCancel={(event) => { if (pending.current) event.preventDefault(); }}
        className="fixed inset-x-0 bottom-0 m-0 max-h-[90dvh] w-full max-w-none overflow-auto rounded-t-3xl bg-white p-5 shadow-xl backdrop:bg-slate-900/35 sm:inset-0 sm:m-auto sm:max-w-lg sm:rounded-3xl">
        <h3 id={titleId} className="text-xl font-semibold">{labels[action]} ?</h3>
        <p className="mt-2 break-words text-sm text-slate-600">
          {action === "transfer"
            ? `${member.displayName} deviendra propriétaire de « ${group.name} ». Vous resterez administrateur et perdrez les droits réservés au propriétaire.`
            : action === "leave"
              ? `Vous perdrez l’accès à « ${group.name} ».`
              : `Cette action concerne ${member.displayName} dans « ${group.name} ».`}
        </p>
        <form className="mt-4 space-y-3" onSubmit={async (event) => {
          event.preventDefault();
          if (pending.current || !actions.includes(action)) return;
          pending.current = true;
          setBusy(true);
          setError("");
          try {
            await requestMemberAction(group.id, await user.getIdToken(), action, member.uid);
            dialog.current?.close();
            if (menu.current) menu.current.open = false;
            onSuccess(action === "leave" ? "Vous avez quitté le groupe." : "Membres du groupe mis à jour.");
          } catch (failure) {
            setError(failure instanceof Error ? failure.message : "Action indisponible.");
          } finally {
            pending.current = false;
            setBusy(false);
          }
        }}>
          {error ? <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p> : null}
          <div className="flex flex-wrap justify-end gap-2">
            <button autoFocus type="button" disabled={busy} className="min-h-11 rounded-xl bg-violet-50 px-3 text-violet-800" onClick={() => dialog.current?.close()}>Annuler</button>
            <button type="submit" disabled={busy || !actions.includes(action)} className="min-h-11 rounded-xl bg-violet-700 px-3 text-white disabled:opacity-60">
              {busy ? "Enregistrement…" : "Confirmer"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
