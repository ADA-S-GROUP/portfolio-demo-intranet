"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import type { PlanFormState } from "@/app/(app)/operations/actions";
import { DEFAULT_INVESTOR_LIMIT, MILESTONES, OPERATION_KINDS, type MilestoneDoneKey, type MilestoneKey } from "@/lib/levees";

type Plan = { kind: string; investorLimit: number | null } & Partial<Record<MilestoneKey | MilestoneDoneKey, string | null>>;

function Submit() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn-primary btn-small" disabled={pending}>
      {pending ? "Un instant…" : "Enregistrer le planning →"}
    </button>
  );
}

const frDate = (d: string) => d.split("-").reverse().join("/");
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

type Status = { tone: "done" | "late" | "soon" | "missing" | "planned"; text: string };

/** Statut d'un jalon d'après ses dates (saisies en cours de frappe comprises). */
function status(planned: string, done: string, deduced: string | undefined, today: string): Status {
  const real = done || deduced;
  if (real) return { tone: "done", text: `Réalisé le ${frDate(real)}${!done && deduced ? " (déduit des souscriptions)" : ""}` };
  if (!planned) return { tone: "missing", text: "Aucune date prévue" };
  const d = days(today, planned);
  if (d < 0) return { tone: "late", text: `En retard de ${-d} jour${-d > 1 ? "s" : ""}` };
  if (d === 0) return { tone: "soon", text: "Prévu aujourd'hui" };
  return { tone: d <= 7 ? "soon" : "planned", text: `Prévu dans ${d} jour${d > 1 ? "s" : ""}` };
}

/**
 * Jalons d'une opération : pour chacun, date prévue et date réalisée. Une date réalisée non saisie est déduite des
 * souscriptions quand c'est possible. Le statut (à planifier, en retard, réalisé…) se met à jour pendant la saisie.
 */
export function PlanForm({
  action,
  operationId,
  plan,
  deduced,
  today,
}: {
  action: (s: PlanFormState, fd: FormData) => Promise<PlanFormState>;
  operationId: string;
  plan: Plan | null;
  deduced: Partial<Record<MilestoneKey, string>>;
  today: string;
}) {
  const [kind, setKind] = useState(plan?.kind ?? "privee");
  const [limit, setLimit] = useState(String(plan?.investorLimit ?? DEFAULT_INVESTOR_LIMIT));
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(MILESTONES.flatMap((m) => [[m.key, plan?.[m.key] ?? ""], [m.done, plan?.[m.done] ?? ""]])),
  );
  const set = (k: string, v: string) => setValues((cur) => ({ ...cur, [k]: v }));

  // Saisie comparée au dernier état enregistré : les statuts bougent pendant la frappe, il faut signaler ce qui
  // n'est pas encore en base (sinon on quitte la fiche en croyant avoir enregistré).
  const snapshot = JSON.stringify({ kind, limit: kind === "privee" ? limit : "", values });
  const [saved, setSaved] = useState(snapshot);
  const dirty = snapshot !== saved;
  const [state, formAction] = useActionState(async (s: PlanFormState, fd: FormData) => {
    const res = await action(s, fd);
    if (!res.error) setSaved(snapshot);
    return res;
  }, {});

  return (
    <form action={formAction} className="plan-form">
      <input type="hidden" name="operation" value={operationId} />
      <div className="plan-row">
        <label className="filter">
          <span>Type</span>
          <select name="kind" value={kind} onChange={(e) => setKind(e.target.value)}>
            {OPERATION_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
          </select>
        </label>
        {kind === "privee" && (
          <label className="filter">
            <span>Limite d&apos;investisseurs</span>
            <input name="limit" type="number" min={1} step={1} value={limit} onChange={(e) => setLimit(e.target.value)} />
          </label>
        )}
      </div>
      <table className="plan-table">
        <thead>
          <tr>
            <th>Jalon</th>
            <th>Prévu</th>
            <th>Réalisé</th>
          </tr>
        </thead>
        <tbody>
          {MILESTONES.map((m, i) => {
            const planned = values[m.key];
            const done = values[m.done];
            const st = status(planned, done, deduced[m.key], today);
            return (
              <tr key={m.key} className={`plan-ms plan-ms-${st.tone}`}>
                <td>
                  <span className="plan-ms-label"><span className="plan-ms-index">{i + 1}</span>{m.label}</span>
                  <span className="plan-ms-status">{st.text}</span>
                </td>
                <td>
                  <input
                    name={m.key}
                    type="date"
                    value={planned}
                    onChange={(e) => set(m.key, e.target.value)}
                    className={planned ? "plan-input plan-input-filled" : st.tone === "missing" ? "plan-input plan-input-missing" : "plan-input"}
                    aria-label={`${m.label} : date prévue`}
                  />
                </td>
                <td>
                  <input
                    name={m.done}
                    type="date"
                    value={done}
                    onChange={(e) => set(m.done, e.target.value)}
                    className={done ? "plan-input plan-input-filled" : st.tone === "late" ? "plan-input plan-input-late" : "plan-input"}
                    aria-label={`${m.label} : date réalisée`}
                    title={"observed" in m ? `Laissé vide : déduit des souscriptions (${m.observed}).` : "Saisie seulement."}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="plan-help">
        Réalisé vide : la date est déduite des souscriptions quand c&apos;est possible (première signature, allocation
        atteinte…). En rouge : date prévue dépassée sans date réalisée.
      </p>
      {dirty && (
        <p className="msg msg-unsaved" role="status">
          Modifications non enregistrées : cliquez sur « Enregistrer le planning » avant de quitter la fiche.
        </p>
      )}
      <div className="filter-actions">
        <Submit />
        {state.error && <p className="msg msg-error" role="alert">{state.error}</p>}
        {state.info && !dirty && <p className="msg msg-info" role="status">{state.info}</p>}
      </div>
    </form>
  );
}
