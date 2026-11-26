"use client";

import { useState, useTransition } from "react";
import { loadTargetPeople } from "@/app/(app)/dashboards/cohortes/actions";
import { STAGES, attioPersonUrl, segmentOf, subLabel, subOf, subsOf, type Segment, type StageKey } from "@/lib/cohortTargets";
import type { SearchParams } from "@/lib/filters";
import { fmtInt, fmtPct } from "@/lib/format";
import type { CohortFlagRow, TargetPerson } from "@/lib/queries/dashboards";

/** Segments colorés (rien à faire pour les sales, ou ailleurs), du plus foncé au plus clair ; « todo » reste vide. */
const SEG: Record<Segment, { name: string; action: string }> = {
  lost: { name: "Lost", action: "Lost Reason renseignée : plus rien à faire." },
  later: { name: "Étape suivante manquante", action: "Déjà plus loin sans cette étape : sans doute pas saisie, à vérifier dans Attio." },
  upstream: { name: "Étape précédente manquante", action: "Il manque une étape d'avant : à compléter dans Attio ou à relancer." },
  planned: { name: "Interaction prévue", action: "Une prochaine interaction est planifiée dans Attio : rien à faire d'ici là." },
  nophone: { name: "Sans téléphone", action: "Aucun numéro : séquence mail plutôt qu'appel." },
  todo: { name: "À traiter", action: "À appeler, y compris ceux dont une étape est à compléter ci-dessous." },
};
const COLORED: Segment[] = ["lost", "planned", "nophone"];
/** Leads à traiter : le stock à appeler, plus ceux dont une étape (avant ou après) est à compléter. */
const toDo = (c: Counts) => c.todo + c.later + c.upstream;

/** subs : leads par sous-segment (« plus loin » : jusqu'où ; « en amont » : ce qui manque), clé `segment:étape`. */
type Counts = { leads: number; reached: number; subs: Record<string, number> } & Record<Segment, number>;
type Cohort = { start: string; label: string };
const ALL = "all";

/**
 * Ciblage par cohorte. On choisit une étape et une cohorte (ou toutes) : le % de l'étape (le même que dans le tableau),
 * puis une barre des leads qui ne l'ont pas atteinte. Elle se remplit de ce qui ne relève plus des sales (lost, allés
 * plus loin, étape d'avant manquante, sans téléphone) ; la partie vide = ce qu'il reste à appeler.
 */
export function CohortTargets({ rows, hasLost, hasPlanned, sp }: { rows: CohortFlagRow[]; hasLost: boolean; hasPlanned: boolean; sp: SearchParams }) {
  const cohorts: Cohort[] = [];
  for (const r of rows) if (!cohorts.some((c) => c.start === r.start)) cohorts.push({ start: r.start, label: r.label });
  const [stageKey, setStageKey] = useState<StageKey>("r0");
  const [cohort, setCohort] = useState<string>(cohorts.at(-1)?.start ?? ALL);
  if (cohorts.length === 0) return null;

  const stage = STAGES.find((s) => s.key === stageKey)!;
  const count = (start: string | null): Counts => {
    const c: Counts = { leads: 0, reached: 0, subs: {}, lost: 0, later: 0, upstream: 0, planned: 0, nophone: 0, todo: 0 };
    for (const r of rows) {
      if (start && r.start !== start) continue;
      c.leads += r.n;
      const seg = segmentOf(stage, r);
      if (seg) {
        c[seg] += r.n;
        const sub = subOf(stage, seg, r);
        if (sub) c.subs[`${seg}:${sub}`] = (c.subs[`${seg}:${sub}`] ?? 0) + r.n;
      } else c.reached += r.n;
    }
    return c;
  };
  const selected = cohort === ALL ? null : cohorts.find((c) => c.start === cohort) ?? cohorts.at(-1)!;

  return (
    <div className="tg">
      <div className="tg-controls">
        <div className="targets-stages" role="tablist" aria-label="Étape du parcours">
          {STAGES.map((s) => (
            <button
              key={s.key}
              type="button"
              role="tab"
              aria-selected={s.key === stageKey}
              className={s.key === stageKey ? "targets-stage targets-stage-on" : "targets-stage"}
              onClick={() => setStageKey(s.key)}
            >
              {s.label}
            </button>
          ))}
        </div>
        <label className="tg-cohort">
          Cohorte
          <select value={selected ? selected.start : ALL} onChange={(e) => setCohort(e.target.value)}>
            {[...cohorts].reverse().map((c) => (
              <option key={c.start} value={c.start}>{c.label}</option>
            ))}
            <option value={ALL}>Toutes, une barre par cohorte</option>
          </select>
        </label>
      </div>

      {selected ? (
        <Detail
          key={`${stageKey}-${selected.start}`}
          c={count(selected.start)}
          label={selected.label}
          start={selected.start}
          stageKey={stageKey}
          hasLost={hasLost}
          hasPlanned={hasPlanned}
          sp={sp}
        />
      ) : (
        <div className="tg-list">
          {cohorts.map((co) => {
            const c = count(co.start);
            return (
              <button key={co.start} type="button" className="tg-row" onClick={() => setCohort(co.start)} title="Voir le détail">
                <span className="tg-row-label">{co.label}</span>
                <span className="tg-row-pct">{fmtPct(c.reached, c.leads)}</span>
                <Bar c={c} />
                <span className="tg-row-todo">{fmtInt(toDo(c))} à traiter</span>
              </button>
            );
          })}
          <p className="section-note">
            % de leads de la cohorte qui ont un {stage.label}, puis la barre de ceux qui ne l&apos;ont pas : plus elle est
            vide, plus il reste à appeler. Cliquez sur une cohorte pour le détail et les noms.
          </p>
        </div>
      )}
    </div>
  );
}

/** Barre des leads sans l'étape : segments colorés, puis la partie vide (à traiter). */
function Bar({ c }: { c: Counts }) {
  const without = c.leads - c.reached;
  return (
    <span className="tg-bar" aria-hidden="true">
      {without > 0 &&
        COLORED.map((s) =>
          c[s] > 0 ? <span key={s} className={`tg-seg tg-seg-${s}`} style={{ width: `${(100 * c[s]) / without}%` }} /> : null,
        )}
    </span>
  );
}

function Detail({
  c,
  label,
  start,
  stageKey,
  hasLost,
  hasPlanned,
  sp,
}: {
  c: Counts;
  label: string;
  start: string;
  stageKey: StageKey;
  hasLost: boolean;
  hasPlanned: boolean;
  sp: SearchParams;
}) {
  const stage = STAGES.find((s) => s.key === stageKey)!;
  const without = c.leads - c.reached;
  const segs: Segment[] = ["todo", "upstream", "later", "planned", "nophone", "lost"].filter(
    (s) =>
      (s !== "upstream" || stage.prev) && (s !== "later" || stage.later.length) && (s !== "lost" || hasLost) && (s !== "planned" || hasPlanned),
  ) as Segment[];

  return (
    <div className="tg-detail">
      <div className="tg-hero">
        <div>
          <span className="tg-hero-value">{fmtPct(c.reached, c.leads)}</span>
          <span className="tg-hero-sub">
            des {fmtInt(c.leads)} leads de {label} ont un {stage.label}
          </span>
        </div>
        <div className="tg-hero-side">
          <span className="tg-hero-value tg-hero-todo">{fmtInt(toDo(c))}</span>
          <span className="tg-hero-sub">à traiter sur {fmtInt(without)} sans {stage.label}</span>
        </div>
      </div>
      {without > 0 ? (
        <>
          <Bar c={c} />
          <ul className="tg-legend">
            {segs.map((s) => (
              <SegmentItem key={s} seg={s} c={c} without={without} stageKey={stageKey} start={start} sp={sp} />
            ))}
          </ul>
        </>
      ) : (
        <p className="section-text">Tous les leads de cette cohorte ont un {stage.label}.</p>
      )}
      {!hasLost && <p className="section-note">Lost Reason pas encore synchronisée : les lost sont comptés ailleurs.</p>}
      {!hasPlanned && (
        <p className="section-note">Prochaine interaction pas encore synchronisée (colonne next_interaction d&apos;obj_people) : comptée dès qu&apos;elle remonte d&apos;Attio.</p>
      )}
    </div>
  );
}

function SegmentItem({
  seg,
  c,
  without,
  stageKey,
  start,
  sp,
}: {
  seg: Segment;
  c: Counts;
  without: number;
  stageKey: StageKey;
  start: string;
  sp: SearchParams;
}) {
  const stage = STAGES.find((s) => s.key === stageKey)!;
  const n = c[seg];
  const subs = subsOf(stage, seg);
  const people = usePeople(sp, stageKey, seg, start, null);
  const name = SEG[seg].name;

  return (
    <li className={seg === "todo" ? "tg-item tg-item-todo" : "tg-item"}>
      <span className={`tg-swatch tg-seg-${seg}`} />
      <span className="tg-item-name">{name}</span>
      <span className="tg-item-n">{fmtInt(seg === "todo" ? toDo(c) : n)}</span>
      <span className="tg-item-pct">{fmtPct(seg === "todo" ? toDo(c) : n, without)}</span>
      <span className="tg-item-action">{SEG[seg].action}</span>
      <PeopleToggle p={people} n={n} />
      {subs.length > 0 && (
        <ul className="tg-sub">
          {subs.map((k) => (
            <SubItem key={k} seg={seg} sub={k} n={c.subs[`${seg}:${k}`] ?? 0} of={n} stageKey={stageKey} start={start} sp={sp} />
          ))}
        </ul>
      )}
      <PeopleList p={people} n={n} />
    </li>
  );
}

/** Une ligne du détail d'« allés plus loin » ou d'« étape d'avant manquante », avec ses noms. */
function SubItem({
  seg,
  sub,
  n,
  of,
  stageKey,
  start,
  sp,
}: {
  seg: Segment;
  sub: StageKey;
  n: number;
  of: number;
  stageKey: StageKey;
  start: string;
  sp: SearchParams;
}) {
  const people = usePeople(sp, stageKey, seg, start, sub);
  return (
    <li className={n > 0 ? "tg-subitem" : "tg-subitem tg-subitem-zero"}>
      <span className="tg-item-name">{subLabel(seg, sub)}</span>
      <span className="tg-item-n">{fmtInt(n)}</span>
      <span className="tg-item-pct">{fmtPct(n, of)}</span>
      <PeopleToggle p={people} n={n} />
      <PeopleList p={people} n={n} />
    </li>
  );
}

type People = { list: TargetPerson[] | null; open: boolean; pending: boolean; toggle: () => void };

function usePeople(sp: SearchParams, stageKey: StageKey, seg: Segment, start: string, sub: StageKey | null): People {
  const [list, setList] = useState<TargetPerson[] | null>(null);
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const toggle = () => {
    if (!open && !list) startTransition(async () => setList(await loadTargetPeople(sp, stageKey, seg, start, sub)));
    setOpen(!open);
  };
  return { list, open, pending, toggle };
}

function PeopleToggle({ p, n }: { p: People; n: number }) {
  return n > 0 ? (
    <button type="button" className="btn-link tg-item-btn" aria-expanded={p.open} onClick={p.toggle}>
      {p.open ? "Masquer" : "Voir les noms →"}
    </button>
  ) : (
    <span />
  );
}

function PeopleList({ p, n }: { p: People; n: number }) {
  if (!p.open) return null;
  return (
    <div className="tg-people">
      {p.pending || !p.list ? (
        <span className="tg-people-wait">Chargement…</span>
      ) : (
        <>
          {p.list.map((x) => (
            <a key={x.id} href={attioPersonUrl(x.id)} target="_blank" rel="noreferrer" className="tg-person">
              {x.name} <span>· entré le {x.created.split("-").reverse().join("/")}</span>
            </a>
          ))}
          {p.list.length < n && <span className="tg-people-wait">Les {p.list.length} plus récents sur {fmtInt(n)}.</span>}
        </>
      )}
    </div>
  );
}
