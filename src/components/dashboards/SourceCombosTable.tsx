"use client";

import { Fragment, useState } from "react";
import { fmtInt } from "@/lib/format";
import type { SourceCombos } from "@/lib/queries/acquisition";

const raw = (v: string | null) => (v ? <code className="acq-raw">{v}</code> : <span className="acq-empty">vide</span>);

/**
 * Combinaisons des 5 utm + sources déclarées, une ligne par groupe (colonne des leads figée à gauche). Un clic sur
 * une ligne déplie ce qui est assigné aujourd'hui aux leads du groupe : lead support, source trackée 1 et 2, lead channel.
 */
export function SourceCombosTable({ combos }: { combos: SourceCombos }) {
  const [open, setOpen] = useState<Set<number>>(new Set());
  const toggle = (i: number) =>
    setOpen((s) => {
      const n = new Set(s);
      if (!n.delete(i)) n.add(i);
      return n;
    });
  const span = combos.columns.length;

  return (
    <table className="table table-compact acq-combos">
      <thead>
        <tr>
          <th className="num acq-sticky">Leads</th>
          {combos.columns.map((c) => <th key={c.key}>{c.label}</th>)}
        </tr>
      </thead>
      <tbody>
        {combos.rows.map((r, i) => {
          const isOpen = open.has(i);
          return (
            <Fragment key={i}>
              <tr className="acq-combo-row" onClick={() => toggle(i)} aria-expanded={isOpen}>
                <td className="num pv-strong acq-sticky">
                  <span className="acq-caret">{isOpen ? "▾" : "▸"}</span> {fmtInt(r.leads)}
                </td>
                {r.values.map((v, j) => <td key={j}>{raw(v)}</td>)}
              </tr>
              {isOpen && (
                <tr className="acq-combo-detail">
                  <td className="acq-sticky" />
                  <td colSpan={span}>
                    <table className="table table-compact acq-sub">
                      <thead>
                        <tr>
                          <th className="num">Leads</th>
                          {combos.detailColumns.map((c) => <th key={c.key}>{c.label}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {r.details.map((d, k) => (
                          <tr key={k}>
                            <td className="num pv-strong">{fmtInt(d.leads)}</td>
                            {d.values.map((v, j) => <td key={j}>{raw(v)}</td>)}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}
      </tbody>
      <tfoot>
        <tr>
          <td className="num acq-sticky">{fmtInt(combos.total)}</td>
          <td colSpan={Math.max(1, span)}>
            leads à qualifier en {fmtInt(combos.groups)} combinaison{combos.groups > 1 ? "s" : ""}
          </td>
        </tr>
      </tfoot>
    </table>
  );
}
