"use client";

import { useState, useTransition } from "react";
import { loadKycWeek, type KycWeekTotals } from "@/app/(app)/dashboards/sales/actions";
import { InfoTip } from "@/components/InfoTip";
import { KYC_AMOUNT, KYC_WEEK_MIN, kycWeekAmount } from "@/lib/commissions";
import { fmtEur, fmtInt } from "@/lib/format";
import { Progress } from "./Progress";
import type { ScopeOption } from "./ScopeSelect";

/**
 * Encadré « Sur la semaine » de Sales › Mes chiffres : la carte KYC et son choix de semaine. Changer de semaine ne
 * recharge que la carte (Server Action loadKycWeek) ; l'URL garde la semaine (`semaine`) pour un rechargement.
 */
export function KycWeekCard({
  expertId,
  showGoal,
  weeks,
  week: initialWeek,
  currentWeek,
  totals: initialTotals,
  todayKyc,
}: {
  expertId: string | null;
  showGoal: boolean;
  weeks: ScopeOption[];
  week: string;
  currentWeek: string;
  totals: KycWeekTotals;
  todayKyc: number;
}) {
  const [week, setWeek] = useState(initialWeek);
  const [totals, setTotals] = useState(initialTotals);
  const [error, setError] = useState(false);
  const [pending, start] = useTransition();

  const change = (w: string) => {
    setWeek(w);
    setError(false);
    const u = new URL(window.location.href);
    if (w === currentWeek) u.searchParams.delete("semaine");
    else u.searchParams.set("semaine", w);
    window.history.replaceState(null, "", u);
    start(async () => {
      const r = await loadKycWeek(expertId, w).catch(() => null);
      if (r) setTotals(r);
      else setError(true);
    });
  };

  const { eligible, kyc } = totals;
  const isCurrent = week === currentWeek;
  return (
    <div className="sl-scope-box sl-scope-week">
      <div className="sl-scope-head">
        <label className="filter">
          <span>Sur la semaine</span>
          <select value={week} onChange={(e) => change(e.target.value)} disabled={pending}>
            {weeks.map((w) => <option key={w.value} value={w.value}>{w.label}</option>)}
          </select>
        </label>
      </div>
      <div className="sl-scope-cards">
        <div className={`kpi-card${pending ? " sl-kyc-loading" : ""}`} aria-busy={pending}>
          <span className="kpi-label">
            KYC de la semaine
            <InfoTip text={`KYC complétés du lundi au dimanche (Conseiller de la fiche People). Comptent pour la commission ceux dont le R1 a été saisi le jour de l'ouverture du compte ou après. Commission : ${KYC_AMOUNT} € par KYC, à partir de ${KYC_WEEK_MIN} dans la semaine.`} />
          </span>
          {pending ? (
            <span className="kpi-sub">Calcul en cours…</span>
          ) : error ? (
            <span className="kpi-sub">Impossible de charger cette semaine, réessayez.</span>
          ) : (
            <>
              <span className="kpi-value">{fmtInt(eligible)}{showGoal && <span className="kpi-value-sub"> / {KYC_WEEK_MIN}</span>}</span>
              {showGoal && (
                <>
                  <Progress value={eligible} max={KYC_WEEK_MIN} />
                  <span className={eligible >= KYC_WEEK_MIN ? "kpi-sub sl-gain" : "kpi-sub"}>
                    {eligible >= KYC_WEEK_MIN
                      ? `Palier atteint : ≈ ${fmtEur(kycWeekAmount(eligible))}`
                      : isCurrent
                        ? `Encore ${fmtInt(KYC_WEEK_MIN - eligible)} d'ici dimanche pour ${fmtEur(KYC_WEEK_MIN * KYC_AMOUNT)}`
                        : `Palier non atteint (${fmtInt(KYC_WEEK_MIN - eligible)} de moins que ${KYC_WEEK_MIN})`}
                  </span>
                </>
              )}
              <span className="kpi-sub">
                qui comptent pour la commission · {fmtInt(kyc)} complétés en tout{isCurrent ? ` · ${fmtInt(todayKyc)} aujourd'hui` : ""}
              </span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
