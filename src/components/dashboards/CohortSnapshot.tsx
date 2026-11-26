import Link from "next/link";
import { PHOTO_PRESETS, shiftDate, type Photo, type SnapCounts, type SnapRow, type SnapStep } from "@/lib/cohortSnapshot";
import type { SearchParams } from "@/lib/filters";
import { fmtInt, fmtPct } from "@/lib/format";
import type { CohortBase } from "@/lib/queries/dashboards";

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

const STEP_NAMES: Record<SnapStep, string> = {
  r0: "R0", r1: "R1", hub: "Hub", kyc: "KYC", clients: "Clients", repeaters: "Repeaters",
};
const STEPS_FOR: Record<CohortBase, SnapStep[]> = {
  lead: ["r0", "r1", "hub", "kyc", "clients", "repeaters"],
  hub: ["kyc", "clients", "repeaters"],
};

const nfPts = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "exceptZero" });
const rate = (c: SnapCounts | null, s: SnapStep) => (c && c.leads > 0 ? c[s] / c.leads : null);

/**
 * Choix de la photo : celle du jour (tableau habituel), ou une photo passée à comparer (raccourcis ou date libre).
 * Liens et formulaire GET : l'état reste dans l'URL (`photo`), avec les filtres en cours.
 */
export function PhotoSwitch({ action, sp, photo, today }: { action: string; sp: SearchParams; photo: Photo | null; today: string }) {
  const keep = Object.entries(sp).filter(([k, v]) => k !== "photo" && one(v)).map(([k, v]) => [k, one(v)] as const);
  const href = (p: string | null) => {
    const u = new URLSearchParams(keep as [string, string][]);
    if (p) u.set("photo", p);
    const q = u.toString();
    const [path, hash] = action.split("#");
    return `${path}${q ? `?${q}` : ""}${hash ? `#${hash}` : ""}`;
  };
  const custom = photo && !PHOTO_PRESETS.some((p) => p.key === photo.key) ? photo.date : "";
  return (
    <div className="cohort-base snap-switch" role="radiogroup" aria-label="Photo du tableau">
      <span className="cohort-base-label">Comparer à</span>
      <div className="switch">
        <Link href={href(null)} role="radio" aria-checked={!photo} className={!photo ? "switch-opt switch-on" : "switch-opt"}>
          Aucune (photo du jour)
        </Link>
        {PHOTO_PRESETS.map((p) => (
          <Link key={p.key} href={href(p.key)} role="radio" aria-checked={photo?.key === p.key} className={photo?.key === p.key ? "switch-opt switch-on" : "switch-opt"}>
            {p.label}
          </Link>
        ))}
      </div>
      <form method="get" action={action} className="snap-date">
        {keep.map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <input type="date" name="photo" aria-label="Photo à une date" defaultValue={custom} max={shiftDate(today, 1)} required />
        <button type="submit" className={custom ? "btn-primary btn-small" : "btn-secondary btn-small"}>Comparer →</button>
      </form>
    </div>
  );
}

/** Écart en points de pourcentage, vert si la part a monté. */
function Pts({ then, now }: { then: number | null; now: number | null }) {
  if (now === null) return <span className="delta delta-flat">·</span>;
  if (then === null) return <span className="delta delta-flat" title="La cohorte n'existait pas encore à la date de la photo.">nouvelle</span>;
  const d = 100 * (now - then);
  const cls = Math.abs(d) < 0.05 ? "delta-flat" : d > 0 ? "delta-good" : "delta-bad";
  return <span className={`delta ${cls}`}>{Math.abs(d) < 0.05 ? "=" : `${nfPts.format(d)} pt`}</span>;
}

/**
 * Tableau des cohortes à deux dates : pour chaque étape, la part de la cohorte qui l'avait atteinte à la date de la
 * photo, la part aujourd'hui et l'écart en points. En tête, ce que les cohortes affichées ont gagné entre les deux.
 */
export function CohortSnapshotTable({
  rows,
  base,
  granularity,
  photo,
  undated,
}: {
  rows: SnapRow[];
  base: CohortBase;
  granularity: "week" | "month";
  photo: Photo;
  undated: Record<SnapStep, number>;
}) {
  if (rows.length === 0) return <div className="card-empty">Aucune cohorte pour ces filtres.</div>;
  const steps = STEPS_FOR[base];
  const baseName = base === "hub" ? "Inscrits Hub" : "Leads";
  const periodName = granularity === "month" ? "mois" : "semaine";

  const zero = (): SnapCounts => ({ leads: 0, r0: 0, r1: 0, hub: 0, kyc: 0, clients: 0, repeaters: 0 });
  const add = (t: SnapCounts, c: SnapCounts | null) => {
    if (c) for (const k of Object.keys(t) as (keyof SnapCounts)[]) t[k] += c[k];
    return t;
  };
  const totNow = rows.reduce((t, r) => add(t, r.now), zero());
  const totThen = rows.reduce((t, r) => add(t, r.then), zero());
  // Mêmes cohortes des deux côtés : le total « avant » ne compte que les cohortes qui existaient déjà
  const oldRows = rows.filter((r) => r.then);
  const totNowOld = oldRows.reduce((t, r) => add(t, r.now), zero());

  const gains = steps.map((s) => ({ s, n: totNow[s] - totThen[s] })).filter((g) => g.n > 0);
  const newLeads = totNow.leads - totThen.leads;
  const undatedSteps = steps.filter((s) => undated[s] > 0);

  return (
    <>
      <p className="period-banner">
        Entre {photo.label} et aujourd&apos;hui, les cohortes affichées ont gagné{" "}
        {gains.length === 0 ? (
          <strong>aucune étape</strong>
        ) : (
          gains.map((g, i) => (
            <span key={g.s}>
              {i > 0 && (i === gains.length - 1 ? " et " : ", ")}
              <strong>
                {fmtInt(g.n)} {STEP_NAMES[g.s]}
              </strong>
            </span>
          ))
        )}
        {newLeads > 0 && <> ; {fmtInt(newLeads)} {base === "hub" ? "inscrits Hub" : "leads"} sont arrivés entre-temps</>}.
      </p>
      <div className="table-scroll table-freeze">
        <table className="table table-compact cohort-table snap-table">
          <thead>
            <tr className="cohort-group-row">
              <th aria-hidden="true" />
              <th colSpan={2} className="cohort-group">{baseName}</th>
              {steps.map((s) => (
                <th key={s} colSpan={3} className="cohort-group col-sep">% {STEP_NAMES[s]}</th>
              ))}
            </tr>
            <tr>
              <th>Cohorte ({periodName})</th>
              <th className="num">Photo</th>
              <th className="num">Auj.</th>
              {steps.map((s) => (
                <Cols key={s} />
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.start}>
                <td>{r.label}</td>
                <td className="num">{r.then ? fmtInt(r.then.leads) : "·"}</td>
                <td className="num">{fmtInt(r.now.leads)}</td>
                {steps.map((s) => (
                  <Cells key={s} then={r.then} now={r.now} s={s} />
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td title="Taux pondérés. L'écart ne porte que sur les cohortes qui existaient déjà à la date de la photo.">
                Total · moyenne
              </td>
              <td className="num">{fmtInt(totThen.leads)}</td>
              <td className="num">{fmtInt(totNow.leads)}</td>
              {steps.map((s) => (
                <Cells key={s} then={oldRows.length ? totThen : null} now={totNow} s={s} pts={oldRows.length ? { then: rate(totThen, s), now: rate(totNowOld, s) } : undefined} />
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="section-note">
        Photo reconstituée à partir des dates des étapes (mêmes dates que la Vue globale) : à la date choisie, un lead
        compte s&apos;il était déjà entré, une étape si elle avait déjà eu lieu. Les deux colonnes suivent cette même
        règle : les taux du jour peuvent donc différer un peu du tableau habituel, qui compte aussi les étapes sans date
        {undatedSteps.length > 0 &&
          ` (ici ${undatedSteps.map((s) => `${fmtInt(undated[s])} ${STEP_NAMES[s]}`).join(", ")} sans date, comptés ni dans l'une ni dans l'autre)`}
        . Une étape retirée depuis dans Attio (KYC refusé, R0 effacé…) disparaît aussi de la photo passée. En vert, la
        part a monté ; une cohorte « nouvelle » n&apos;existait pas encore. Le total compare les cohortes déjà présentes
        à la date de la photo.
      </p>
    </>
  );
}

function Cols() {
  return (
    <>
      <th className="num col-sep">Photo</th>
      <th className="num">Auj.</th>
      <th className="num">Écart</th>
    </>
  );
}

function Cells({
  then,
  now,
  s,
  pts,
}: {
  then: SnapCounts | null;
  now: SnapCounts;
  s: SnapStep;
  pts?: { then: number | null; now: number | null };
}) {
  const gained = then ? now[s] - then[s] : null;
  return (
    <>
      <td className="num col-sep snap-then" title={then ? `${fmtInt(then[s])} sur ${fmtInt(then.leads)}` : undefined}>
        {then ? fmtPct(then[s], then.leads) : "·"}
      </td>
      <td className="num" title={`${fmtInt(now[s])} sur ${fmtInt(now.leads)}${gained ? ` (+${fmtInt(gained)})` : ""}`}>
        {fmtPct(now[s], now.leads)}
      </td>
      <td className="num">
        <Pts then={pts ? pts.then : rate(then, s)} now={pts ? pts.now : rate(now, s)} />
      </td>
    </>
  );
}
