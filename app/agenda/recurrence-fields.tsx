"use client";

import { useState } from "react";
import { maxOccurrences, ruleLabel, weekdays } from "../../src/lib/recurrence";
import type { Rule, Scope } from "../../src/lib/recurrence";

const field = "block w-full min-w-0 rounded-xl bg-slate-100 p-2";
export function ScopeField({ scope, change }: { scope: Scope; change: (scope: Scope) => void }) {
  return <label className="block">Appliquer à
    <select className={field} value={scope} onChange={(event) => change(event.target.value as Scope)}>
      <option value="one">Cet événement uniquement</option>
      <option value="following">Cet événement et les suivants</option>
      <option value="all">Tous les événements de la série</option>
    </select>
  </label>;
}

export function RecurrenceFields({ rule, change, series }: {
  rule: Rule | null; change: (value: Rule | null) => void; series: boolean;
}) {
  const [last, setLast] = useState<Rule>(() => rule ?? {
    version: 1, frequency: "daily", interval: 1, days: [], end: { type: "never" },
  });
  const update = (value: Rule) => { setLast(value); change(value); };
  return <fieldset className="min-w-0 space-y-2 rounded-xl bg-violet-50 p-3">
    <legend className="font-semibold text-violet-900">Répétition</legend>
    <label className="block">Fréquence<select className={field} value={rule?.frequency ?? ""}
      onChange={(event) => {
        const frequency = event.target.value as Rule["frequency"] | "";
        if (!frequency) change(null);
        else update({ ...last, frequency, days: frequency === "weekly" ? last.days : [] });
      }}>
      {!series ? <option value="">Ne se répète pas</option> : null}
      <option value="daily">Quotidienne</option><option value="weekly">Hebdomadaire</option>
      <option value="monthly">Mensuelle</option><option value="yearly">Annuelle</option>
    </select></label>
    {rule ? <>
      <label className="block">Intervalle ({ { daily: "jours", weekly: "semaines", monthly: "mois", yearly: "années" }[rule.frequency] })
        <input type="number" className={field} required min={1} max={52} value={rule.interval || ""}
          onChange={(event) => update({ ...rule, interval: Number(event.target.value) })} />
      </label>
      {rule.frequency === "weekly" ? <fieldset>
        <legend className="text-xs">Jours répétés (inclure le jour de début)</legend>
        <div className="flex flex-wrap gap-1">
          {weekdays.map((label, index) => <button key={label} type="button" aria-pressed={rule.days.includes(index)}
            className="min-h-9 rounded-lg border border-violet-200 bg-white px-2 text-xs aria-pressed:bg-violet-700 aria-pressed:text-white"
            onClick={() => update({ ...rule, days: rule.days.includes(index) ? rule.days.filter((day) => day !== index)
              : [...rule.days, index].sort((a, b) => a - b) })}>{label}</button>)}
        </div>
      </fieldset> : null}
      <label className="block">Fin de la répétition<select className={field} value={rule.end.type} onChange={(event) => {
        const type = event.target.value;
        update({ ...rule, end: type === "until" ? { type, date: "" } : type === "count" ? { type, count: 10 } : { type: "never" } });
      }}><option value="never">Sans date de fin</option><option value="until">Jusqu’à une date</option><option value="count">Après un nombre d’occurrences</option></select></label>
      {rule.end.type === "until" ? <label className="block">Dernier jour inclus<input type="date" className={field} required value={rule.end.date}
        onChange={(event) => update({ ...rule, end: { type: "until", date: event.target.value } })} /></label> : null}
      {rule.end.type === "count" ? <label className="block">Nombre d’occurrences<input type="number" className={field} required min={1} max={maxOccurrences}
        value={rule.end.count || ""} onChange={(event) => update({ ...rule, end: { type: "count", count: Number(event.target.value) } })} /></label> : null}
      <p className="text-xs text-violet-900" aria-live="polite">{ruleLabel(rule)}</p>
    </> : null}
  </fieldset>;
}
