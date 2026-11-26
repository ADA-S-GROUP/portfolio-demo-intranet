"use client";

import { useState, useTransition } from "react";
import { loadKycAccounts } from "@/app/(app)/dashboards/kyc/actions";
import { attioPersonUrl } from "@/lib/cohortTargets";
import { fmtInt } from "@/lib/format";
import { kycState, LATE_DAYS, REFUSED_SEGMENTS, refusedSegment, hubKycUrl, type KycState, type RefusedSegment } from "@/lib/kyc";
import type { KycAccount } from "@/lib/queries/kyc";

const frDate = (d: string) => d.slice(0, 10).split("-").reverse().join("/");
const frStamp = (s: string) => `${frDate(s)} ${s.slice(11, 16)}`;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

type Filter = RefusedSegment | "all";

/**
 * Une liste de comptes du suivi KYC, repliée : rien n'est chargé tant qu'on ne l'ouvre pas (Server Action
 * loadKycAccounts). Pour les refusés, une colonne « Relance » (à relancer ou pourquoi pas) et un filtre, « À relancer »
 * par défaut.
 */
export function KycAccountList({
  title,
  hint,
  count,
  states,
  from,
  to,
  today,
  limit,
  defaultOpen = false,
}: {
  title: string;
  hint: string;
  count: number | null;
  states: KycState[];
  from: string | null;
  to: string | null;
  today: string;
  limit: number;
  defaultOpen?: boolean;
}) {
  const [rows, setRows] = useState<KycAccount[] | null>(null);
  const [error, setError] = useState(false);
  const [pending, start] = useTransition();
  const refused = states.length === 1 && states[0] === "refused";
  const [filter, setFilter] = useState<Filter>(refused ? "chase" : "all");

  const load = (open: boolean) => {
    if (!open || rows || pending) return;
    setError(false);
    start(async () => {
      try {
        setRows(await loadKycAccounts(states, from, to));
      } catch {
        setError(true);
      }
    });
  };

  const shown = rows && refused && filter !== "all" ? rows.filter((a) => a.segment === filter) : rows;
  const bySeg = (k: RefusedSegment) => rows?.filter((a) => a.segment === k).length ?? 0;

  return (
    <details className="kyc-list" open={defaultOpen} onToggle={(e) => load((e.currentTarget as HTMLDetailsElement).open)}>
      <summary>
        <span className="kyc-list-title">{title}</span>
        {count !== null && <span className="kyc-list-count">{fmtInt(count)}</span>}
        <span className="kyc-list-hint">{hint}</span>
      </summary>
      <div className="kyc-list-body">
        {error ? (
          <div className="card-empty">Impossible de charger la liste. Refermez puis rouvrez pour réessayer.</div>
        ) : !rows ? (
          <div className="card-empty">Chargement…</div>
        ) : rows.length === 0 ? (
          <div className="card-empty">{states.includes("pending") ? "Aucun KYC en attente : tout est traité." : "Aucun compte sur ces filtres."}</div>
        ) : (
          <>
            {refused && (
              <div className="presets kyc-list-filters">
                {REFUSED_SEGMENTS.map((s) => (
                  <button key={s.key} type="button" className={filter === s.key ? "preset-active" : undefined} onClick={() => setFilter(s.key)} title={s.help}>
                    {s.label} ({fmtInt(bySeg(s.key))})
                  </button>
                ))}
                <button type="button" className={filter === "all" ? "preset-active" : undefined} onClick={() => setFilter("all")}>
                  Tous ({fmtInt(rows.length)})
                </button>
              </div>
            )}
            {shown && shown.length === 0 ? (
              <div className="card-empty">Personne dans cette case.</div>
            ) : (
              <div className="table-scroll">
                <table className="table table-compact">
                  <thead>
                    <tr>
                      <th>Compte</th>
                      <th>État</th>
                      {refused && <th>Relance</th>}
                      <th>Ouvert le</th>
                      <th>Complété le</th>
                      <th>Décision</th>
                      <th className="num">Attente</th>
                      <th>Ouvrir</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown!.map((a) => {
                      const decision = a.validatedAt ?? a.refusedAt;
                      const recompleted = a.waitFrom && a.completedAt && a.waitFrom !== a.completedAt;
                      const wait =
                        a.state === "pending" && a.waitFrom
                          ? daysBetween(a.waitFrom.slice(0, 10), today)
                          : a.completedAt && decision
                            ? daysBetween(a.completedAt.slice(0, 10), decision.slice(0, 10))
                            : null;
                      const seg = a.segment ? refusedSegment(a.segment) : null;
                      return (
                        <tr key={a.id}>
                          <td>{a.name ?? "Compte sans nom"}</td>
                          <td>
                            <span className="kyc-state"><i className="key" style={{ background: kycState(a.state).color }} />{kycState(a.state).short}</span>
                            {a.status && <span className="cell-sub">{a.status}</span>}
                          </td>
                          {refused && (
                            <td>
                              {seg && <span className="kyc-state"><i className="key" style={{ background: seg.color }} />{seg.short}</span>}
                              {a.segment === "lost" && a.lostReason && <span className="cell-sub">{a.lostReason}</span>}
                              {a.segment === "planned" && a.nextInteraction && <span className="cell-sub">le {frDate(a.nextInteraction)}</span>}
                            </td>
                          )}
                          <td>{a.opened ? frDate(a.opened) : "–"}</td>
                          <td>
                            {a.completedAt ? frStamp(a.completedAt) : "–"}
                            {recompleted && <span className="cell-sub">recomplété le {frStamp(a.waitFrom!)}</span>}
                          </td>
                          <td>
                            {a.validatedAt ? `Validé le ${frStamp(a.validatedAt)}` : a.refusedAt ? `Refusé le ${frStamp(a.refusedAt)}` : "–"}
                            {a.validatedAt && a.refusedAt && <span className="cell-sub">refusé d&apos;abord le {frStamp(a.refusedAt)}</span>}
                          </td>
                          <td className={`num${a.state === "pending" && wait !== null && wait > LATE_DAYS ? " kyc-late" : ""}`}>
                            {wait === null ? "–" : `${wait} j`}
                          </td>
                          <td>
                            <span className="kyc-links">
                              {a.hubId && <a href={hubKycUrl(a.hubId)} target="_blank" rel="noreferrer">Hub ↗</a>}
                              {a.personId && <a href={attioPersonUrl(a.personId)} target="_blank" rel="noreferrer">Attio ↗</a>}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {rows[0].total > rows.length && (
              <p className="cell-sub">Les {fmtInt(limit)} premiers sur {fmtInt(rows[0].total)}.</p>
            )}
          </>
        )}
      </div>
    </details>
  );
}
