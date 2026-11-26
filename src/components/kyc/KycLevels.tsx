"use client";

import { useState, useTransition } from "react";
import { loadRefusedBreakdown } from "@/app/(app)/dashboards/kyc/actions";
import { InfoTip } from "@/components/InfoTip";
import { fmtInt, fmtPct } from "@/lib/format";
import { ATTIO_REFUSED_VIEW_URL, kycState, REFUSED_SEGMENTS, type KycState } from "@/lib/kyc";
import type { RefusedBreakdown } from "@/lib/queries/kyc";

type Counts = { completed: number; validated: number; refused: number; returned: number; pending: number };

/** Les deux états qui demandent une action de notre part, puis ceux qui n'en demandent pas. */
type Shown = Exclude<KycState, "todo">;
const ACTION: Shown[] = ["pending", "refused"];
const OTHERS: Shown[] = ["validated", "returned"];

/**
 * Ligne du bas du bandeau KYC : le total des KYC complétés de la période, puis leur état actuel, les deux états à
 * traiter (en attente, refusés) en tête et soulignés. Un clic sur « Refusés » charge et déplie, juste en dessous, la
 * barre de ce qu'il faut vraiment relancer (le chiffre des refusés, lui, ne change pas).
 */
export function KycLevels({ counts, from, to, periodLabel }: { counts: Counts; from: string | null; to: string | null; periodLabel: string }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<RefusedBreakdown | null>(null);
  const [error, setError] = useState(false);
  const [pending, start] = useTransition();
  const treated = counts.validated + counts.refused;

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && !data && !pending) {
      setError(false);
      start(async () => {
        try {
          setData(await loadRefusedBreakdown(from, to));
        } catch {
          setError(true);
        }
      });
    }
  };

  const level = (k: Shown) => {
    const s = kycState(k);
    const action = ACTION.includes(k);
    const label = (
      <>
        <span className="key" style={{ background: s.color }} />
        {s.label}
      </>
    );
    return (
      <div key={k} className={`lv-level${action ? " kyc-level-action" : " kyc-level-quiet"}${k === "refused" && open ? " kyc-level-open" : ""}`}>
        <span className="lv-level-label">
          {k === "refused" ? (
            <button type="button" className="kyc-level-toggle" onClick={toggle} aria-expanded={open} aria-controls="kyc-refused-split">
              {label}
              <span className="kyc-level-caret" aria-hidden>{open ? "▴" : "▾"}</span>
            </button>
          ) : (
            label
          )}
          <InfoTip text={s.help} />
        </span>
        <span className="lv-level-value">{fmtInt(counts[k])}</span>
        <span className="lv-level-sub">
          {fmtPct(counts[k], counts.completed)}
          {action && <span className="kyc-level-tag">à traiter</span>}
        </span>
        {k === "refused" && (
          <a className="kyc-level-link" href={ATTIO_REFUSED_VIEW_URL} target="_blank" rel="noreferrer">Vue Attio ↗</a>
        )}
      </div>
    );
  };

  return (
    <>
      <div className="lv-levels">
        <div className="lv-level">
          <span className="lv-level-label">
            Total complétés
            <InfoTip
              text={`Tous les KYC remplis au moins une fois par l'investisseur ${periodLabel} (date de première complétion), quel que soit leur état aujourd'hui : c'est la somme des quatre cases à droite (en attente + refusés + validés + renvoyés). « En attente de validation » = ceux d'entre eux encore au statut COMPLETED aujourd'hui. Traités = validés ou refusés.`}
            />
          </span>
          <span className="lv-level-value">{fmtInt(counts.completed)}</span>
          <span className="lv-level-sub">{fmtPct(treated, counts.completed)} traités</span>
        </div>
        {ACTION.map(level)}
        {OTHERS.map(level)}
      </div>
      {open && (
        <div id="kyc-refused-split" className="kyc-split">
          {error ? (
            <span className="kyc-split-text">Impossible de charger la répartition. Réessayez.</span>
          ) : !data ? (
            <span className="kyc-split-text">Chargement…</span>
          ) : data.total === 0 ? (
            <span className="kyc-split-text">Aucun KYC refusé {periodLabel}.</span>
          ) : (
            <>
              <div className="kyc-split-head">
                <span className="kyc-split-value">{fmtInt(data.chase)}</span>
                <span className="kyc-split-text">
                  à aller chercher sur {fmtInt(data.total)} refusés {periodLabel}
                  <InfoTip
                    text={`Chaque refusé tombe dans la première case qui s'applique : la personne a déjà un autre compte au KYC validé (même profil Hub) ; Lost Reason renseignée sur son profil${data.hasLost ? "" : " (pas encore dans la base)"} ; prochaine interaction prévue sur sa fiche People, aujourd'hui ou plus tard${data.hasPlanned ? "" : " (pas encore dans la base)"} ; sinon, à relancer. Le nombre de refusés du bandeau ne change pas.`}
                  />
                </span>
              </div>
              <div className="kyc-split-bar" role="img" aria-label={REFUSED_SEGMENTS.map((s) => `${s.label} : ${data[s.key]}`).join(", ")}>
                {REFUSED_SEGMENTS.filter((s) => data[s.key] > 0).map((s) => (
                  <span
                    key={s.key}
                    className={`kyc-split-seg${s.key === "chase" ? " kyc-split-seg-main" : ""}`}
                    style={{ flexGrow: data[s.key], background: s.color }}
                    title={`${s.label} : ${fmtInt(data[s.key])} (${fmtPct(data[s.key], data.total)}). ${s.help}`}
                  />
                ))}
              </div>
              <div className="kyc-split-legend">
                {REFUSED_SEGMENTS.map((s) => (
                  <span key={s.key} title={s.help}>
                    <i className="key" style={{ background: s.color }} />
                    {s.label} <strong>{fmtInt(data[s.key])}</strong>
                  </span>
                ))}
                <a href="#comptes" className="kyc-split-more">Voir les noms ↓</a>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}
