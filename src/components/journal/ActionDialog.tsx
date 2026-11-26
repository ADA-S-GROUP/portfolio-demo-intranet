"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { addAction, updateAction } from "@/app/(app)/operations/journal/actions";
import { ACTION_KINDS, KPIS, allCohorts, isActionKind, type ActionItem, type ActionKind, type Granularity, type Kpi, type Scope } from "@/lib/actionLog";
import { CohortMultiSelect } from "./CohortMultiSelect";
import { ErrorTargetFields } from "./ErrorTargetFields";

type Draft = {
  kind: ActionKind | "";
  title: string;
  startedOn: string;
  note: string;
  // Cohortes & KPI
  kpis: Kpi[];
  scope: Scope;
  granularity: Granularity;
  cohorts: string[];
  // Stack & erreurs
  systems: string[];
  codes: string[];
};

/**
 * Fenêtre « Noter une action ». On choisit d'abord le type d'action (ACTION_KINDS) : le reste du formulaire n'apparaît
 * qu'ensuite, avec les champs de ce type. Communs : ce que l'on fait, quand, une note. Cohortes & KPI : KPI visés, des
 * cohortes (par date d'entrée du lead) ou toutes à partir de la date. Stack & erreurs : systèmes et codes d'erreur.
 * Sert à la saisie (crayon des tableaux de bord, journal) et à la modification d'une action du journal (`item`, type figé).
 */
export function ActionDialog({
  open,
  onClose,
  onSaved,
  today,
  firstDay,
  item,
  initialGranularity = "week",
  initialKind = null,
  showJournalLink = false,
}: {
  open: boolean;
  onClose: () => void;
  onSaved?: () => void;
  today: string;
  /** Jour du premier lead : la liste des cohortes remonte jusque-là. */
  firstDay: string;
  item?: ActionItem;
  initialGranularity?: Granularity;
  /** Type présélectionné (onglet du crayon) ; null = on choisit d'abord. */
  initialKind?: ActionKind | null;
  showJournalLink?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const kindRef = useRef<HTMLSelectElement>(null);
  const empty = (): Draft => ({ kind: initialKind ?? "", title: "", startedOn: today, note: "", kpis: [], scope: "cohorts", granularity: initialGranularity, cohorts: [], systems: [], codes: [] });
  const [d, setD] = useState<Draft>(empty);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      if (item)
        setD({
          kind: item.kind,
          title: item.title,
          startedOn: item.startedOn,
          note: item.note ?? "",
          kpis: item.kpis,
          scope: item.scope,
          granularity: item.granularity,
          cohorts: item.cohorts,
          systems: item.errors?.systems ?? [],
          codes: item.errors?.codes ?? [],
        });
      // Un brouillon commencé est gardé ; sinon on repart du type et de la granularité de l'onglet.
      else setD((cur) => (cur.title || cur.note ? cur : empty()));
      setError(null);
      setSaved(false);
      dlg.showModal();
      requestAnimationFrame(() => (item || initialKind ? field.current?.focus() : kindRef.current?.focus()));
    }
    if (!open && dlg.open) dlg.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const options = allCohorts(firstDay, today, d.granularity);
  // Une cohorte déjà choisie plus ancienne que le premier lead connu (modification) reste dans la liste.
  const shown = [...new Set([...options, ...d.cohorts])].sort().reverse();
  const kind = ACTION_KINDS.find((k) => k.key === d.kind);

  const submit = () =>
    start(async () => {
      const r = item ? await updateAction(item.id, d) : await addAction(d);
      if (r.error) return setError(r.error);
      setError(null);
      onSaved?.();
      if (item || !showJournalLink) return onClose();
      setD(empty());
      setSaved(true);
    });

  return (
    <dialog ref={ref} className="dlg tk-dlg" onClose={onClose} onMouseDown={(e) => e.target === ref.current && !pending && onClose()} aria-labelledby="al-dlg-title">
      {open && (
        <form className="dlg-body tk-form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <div className="dlg-head">
            <div>
              <span className="eyebrow">Journal des actions</span>
              <h2 id="al-dlg-title" className="dlg-title">{item ? "Modifier l'action." : "Noter une action."}</h2>
            </div>
            <button type="button" className="te-icon" onClick={onClose} aria-label="Fermer" title="Fermer">✕</button>
          </div>

          {saved ? (
            <div className="al-saved">
              <p className="msg">Action notée. Son impact se calcule tout seul dans le journal, au fil des jours.</p>
              <div className="tk-form-actions">
                <Link href="/operations/journal" className="btn-primary btn-small" onClick={onClose}>Voir le journal →</Link>
                <button type="button" className="btn-link" onClick={() => setSaved(false)}>Noter une autre action</button>
              </div>
            </div>
          ) : (
            <>
              <label className="tk-field">
                <span>Type d&apos;action</span>
                <select
                  ref={kindRef}
                  value={d.kind}
                  disabled={!!item}
                  onChange={(e) => setD({ ...d, kind: isActionKind(e.target.value) ? e.target.value : "" })}
                  required
                >
                  <option value="" disabled>Choisir le type d&apos;action…</option>
                  {ACTION_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
                </select>
                {kind && <span className="tk-field-help">{kind.help}</span>}
              </label>

              {kind && (
                <>
                  <label className="tk-field">
                    <span>Action</span>
                    <textarea
                      ref={field}
                      value={d.title}
                      onChange={(e) => setD({ ...d, title: e.target.value })}
                      rows={2}
                      maxLength={200}
                      placeholder={kind.placeholder}
                      required
                    />
                  </label>

                  {d.kind === "errors" ? (
                    <ErrorTargetFields systems={d.systems} codes={d.codes} onChange={(v) => setD({ ...d, ...v })} />
                  ) : (
                    <>
                      <div className="tk-field">
                        <span>KPI visé{d.kpis.length > 1 ? "s" : ""}</span>
                        <div className="al-chips">
                          {KPIS.map((k) => (
                            <button key={k.key} type="button" aria-pressed={d.kpis.includes(k.key)} className={d.kpis.includes(k.key) ? "al-chip al-chip-on" : "al-chip"} onClick={() => setD({ ...d, kpis: toggle(d.kpis, k.key) })}>
                              {k.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="tk-field">
                        <span>Sur quelles cohortes ?</span>
                        <div className="switch al-switch" role="radiogroup" aria-label="Cible">
                          {([["cohorts", "Des cohortes précises"], ["from_date", "Toutes, à partir de la date"]] as const).map(([v, l]) => (
                            <button key={v} type="button" role="radio" aria-checked={d.scope === v} className={d.scope === v ? "switch-opt switch-on" : "switch-opt"} onClick={() => setD({ ...d, scope: v })}>
                              {l}
                            </button>
                          ))}
                        </div>
                        {d.scope === "cohorts" ? (
                          <>
                            <div className="al-cohort-head">
                              <div className="switch" role="radiogroup" aria-label="Cohortes par">
                                {([["week", "Semaines"], ["month", "Mois"]] as const).map(([v, l]) => (
                                  <button key={v} type="button" role="radio" aria-checked={d.granularity === v} className={d.granularity === v ? "switch-opt switch-on" : "switch-opt"} onClick={() => setD({ ...d, granularity: v, cohorts: v === d.granularity ? d.cohorts : [] })}>
                                    {l}
                                  </button>
                                ))}
                              </div>
                              <CohortMultiSelect options={shown} values={d.cohorts} onChange={(cohorts) => setD({ ...d, cohorts })} granularity={d.granularity} />
                            </div>
                            <span className="tk-field-help">Cohortes par date d&apos;entrée du lead, comme dans la Vue cohortes. Une relance sur les leads de W38 = la cohorte W38.</span>
                          </>
                        ) : (
                          <span className="tk-field-help">Pour un changement de process (nouveau script, nouvelle séquence) : on comparera les cohortes entrées après la date à celles d&apos;avant, au même âge.</span>
                        )}
                      </div>
                    </>
                  )}

                  <div className="tk-row">
                    <label className="tk-field filter">
                      <span>Démarrée le</span>
                      <input type="date" value={d.startedOn} max={today} onChange={(e) => setD({ ...d, startedOn: e.target.value })} required />
                    </label>
                    <label className="tk-field filter al-grow">
                      <span>Note (facultatif)</span>
                      <input value={d.note} maxLength={1000} placeholder={d.kind === "errors" ? "Workflows touchés, réglage avant / après…" : "Qui s'en charge, sur quelle liste, ce qui change…"} onChange={(e) => setD({ ...d, note: e.target.value })} />
                    </label>
                  </div>
                </>
              )}

              {error && <p className="msg msg-error" role="alert">{error}</p>}
              <div className="tk-form-actions">
                <button type="submit" className="btn-primary btn-small" disabled={pending || !kind}>
                  {item ? "Enregistrer →" : "Noter l'action →"}
                </button>
                <button type="button" className="btn-link" onClick={onClose}>Annuler</button>
              </div>
            </>
          )}
        </form>
      )}
    </dialog>
  );
}
