"use client";

import { useEffect, useState, useTransition } from "react";
import { loadCheckRecords } from "@/app/(app)/dashboards/donnees/actions";
import { DATA_CHECKS, RECORDS_PAGE, SEVERITIES, VALUES_PAGE, attioRecordUrl, hubRecordUrl, type DataCheck } from "@/lib/dataChecks";
import { fmtInt } from "@/lib/format";
import type { CheckGroup, CheckRecord, CheckSummary } from "@/lib/queries/dataChecks";

const frDate = (d: string | null) => (d ? d.slice(0, 10).split("-").reverse().join("/") : "–");

/**
 * Les contrôles de Santé des données, du plus grave au moins grave puis du plus gros au plus petit. Trois niveaux
 * repliés : le contrôle (ce qui est vérifié, comment corriger), ses valeurs (la plus fréquente d'abord, 10 par 10),
 * puis les fiches d'une valeur avec leurs liens Hub et Attio, chargées à l'ouverture et 10 par 10 (Server Action
 * loadCheckRecords). Les contrôles sans anomalie sont listés à part, pour savoir ce qui est vérifié.
 */
export function DataChecks({ summaries }: { summaries: CheckSummary[] }) {
  const byKey = new Map(summaries.map((s) => [s.key, s]));
  const rows = DATA_CHECKS.flatMap((c) => {
    const s = byKey.get(c.key);
    return s ? [{ check: c, summary: s }] : [];
  });
  const open = rows
    .filter((r) => r.summary.total > 0)
    .sort((a, b) => SEVERITIES[a.check.severity].rank - SEVERITIES[b.check.severity].rank || b.summary.total - a.summary.total);
  const clean = rows.filter((r) => r.summary.total === 0);

  return (
    <div className="dc">
      {open.length === 0 ? (
        <div className="card-empty">Aucune anomalie relevée.</div>
      ) : (
        <div className="kyc-lists">
          {open.map(({ check, summary }) => (
            <CheckPanel key={check.key} check={check} summary={summary} />
          ))}
        </div>
      )}
      {clean.length > 0 && (
        <details className="dc-clean">
          <summary>
            {clean.length} contrôle{clean.length > 1 ? "s" : ""} sans anomalie
          </summary>
          <ul>
            {clean.map(({ check }) => (
              <li key={check.key}>
                <span className={SEVERITIES[check.severity].className}>{SEVERITIES[check.severity].label}</span>{" "}
                <strong>{check.label}</strong> <span className="dh-help">{check.control}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function CheckPanel({ check, summary }: { check: DataCheck; summary: CheckSummary }) {
  const sev = SEVERITIES[check.severity];
  const flat = check.valueLabel === null;
  const [shown, setShown] = useState(VALUES_PAGE);
  const [opened, setOpened] = useState(false);
  const values = summary.groups;
  const rest = values.length - shown;

  return (
    <details className="kyc-list dc-check" onToggle={(e) => (e.currentTarget as HTMLDetailsElement).open && setOpened(true)}>
      <summary>
        <span className={sev.className}>{sev.label}</span>
        <span className="kyc-list-title">{check.label}</span>
        <span className="kyc-list-count">{fmtInt(summary.total)}</span>
        <span className="kyc-list-hint">
          {!flat && `${fmtInt(values.length)} valeur${values.length > 1 ? "s" : ""} · `}
          {summary.last ? `dernier cas le ${frDate(summary.last)}` : check.source}
        </span>
      </summary>
      <div className="kyc-list-body">
        <dl className="dc-about">
          <dt>Contrôle</dt>
          <dd>{check.control}</dd>
          <dt>À faire</dt>
          <dd>{check.action}</dd>
          <dt>Source</dt>
          <dd>{check.source}</dd>
        </dl>
        {flat ? (
          opened && <RecordList check={check} item={values[0]?.item ?? null} />
        ) : (
          <>
            <div className="dc-values">
              <div className="dc-values-head">
                <span>{check.valueLabel}</span>
                <span className="num">Cas</span>
                <span>Dernier cas</span>
              </div>
              {values.slice(0, shown).map((g) => (
                <ValueRow key={g.item ?? "∅"} check={check} group={g} />
              ))}
            </div>
            {rest > 0 && (
              <button type="button" className="btn-link dc-more" onClick={() => setShown((n) => n + VALUES_PAGE)}>
                Afficher {Math.min(rest, VALUES_PAGE)} valeur{Math.min(rest, VALUES_PAGE) > 1 ? "s" : ""} de plus (encore {fmtInt(rest)})
              </button>
            )}
          </>
        )}
      </div>
    </details>
  );
}

function ValueRow({ check, group }: { check: DataCheck; group: CheckGroup }) {
  const [opened, setOpened] = useState(false);
  const head = (
    <>
      <span className="dc-value-label">{group.item ?? "(vide)"}</span>
      <span className="num">{fmtInt(group.nb)}</span>
      <span>{frDate(group.last)}</span>
    </>
  );
  if (!check.records) return <div className="dc-value dc-value-leaf">{head}</div>;
  return (
    <details className="dc-value" onToggle={(e) => (e.currentTarget as HTMLDetailsElement).open && setOpened(true)}>
      <summary>{head}</summary>
      {opened && <RecordList check={check} item={group.item} />}
    </details>
  );
}

function RecordList({ check, item }: { check: DataCheck; item: string | null }) {
  const [rows, setRows] = useState<CheckRecord[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [error, setError] = useState(false);
  const [pending, start] = useTransition();

  const more = (offset: number) => {
    setError(false);
    start(async () => {
      try {
        const page = await loadCheckRecords(check.key, item, offset);
        setRows((r) => (offset === 0 ? page : [...r, ...page]));
        setTotal(page[0]?.total ?? (offset === 0 ? 0 : total));
      } catch {
        setError(true);
      }
    });
  };

  // Première page à l'ouverture.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => more(0), []);

  if (error && rows.length === 0) return <div className="card-empty">Impossible de charger les fiches. Refermez puis rouvrez pour réessayer.</div>;
  if (total === null) return <div className="card-empty">Chargement…</div>;
  if (total === 0) return <div className="card-empty">Plus aucun cas : la donnée a été corrigée depuis le chargement de la page.</div>;

  const rest = total - rows.length;
  return (
    <div className="dc-records">
      <div className="table-scroll">
        <table className="table table-compact">
          <thead>
            <tr>
              <th>Fiche</th>
              <th>Détail</th>
              <th>Date</th>
              <th>Ouvrir</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={`${r.id ?? "x"}-${i}`}>
                <td>
                  {r.name ?? "Sans nom"}
                  {r.email && <span className="cell-sub">{r.email}</span>}
                </td>
                <td className="dh-help">{r.detail ?? "–"}</td>
                <td>{frDate(r.at)}</td>
                <td>
                  {(r.hubKind && r.hubId) || (r.kind && r.id) ? (
                    <span className="kyc-links">
                      {r.hubKind && r.hubId && (
                        <a href={hubRecordUrl(r.hubKind, r.hubId)} target="_blank" rel="noreferrer">
                          Hub ↗
                        </a>
                      )}
                      {r.kind && r.id && (
                        <a href={attioRecordUrl(r.kind, r.id)} target="_blank" rel="noreferrer">
                          Attio ↗
                        </a>
                      )}
                    </span>
                  ) : (
                    "–"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="cell-sub dc-records-foot">
        {fmtInt(rows.length)} sur {fmtInt(total)}
        {rest > 0 && (
          <>
            {" · "}
            <button type="button" className="btn-link" disabled={pending} onClick={() => more(rows.length)}>
              {pending ? "Chargement…" : `Charger ${Math.min(rest, RECORDS_PAGE)} de plus`}
            </button>
          </>
        )}
        {error && " · Échec du chargement, réessayez."}
      </p>
    </div>
  );
}
