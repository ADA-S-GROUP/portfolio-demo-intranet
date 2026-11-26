import Link from "next/link";
import { requireView } from "@/lib/auth/views";
import { OperationPicker } from "@/components/OperationPicker";
import { OperationsTabs } from "@/components/operations/OperationsTabs";
import { Gantt, barOf } from "@/components/operations/Gantt";
import { PlanForm } from "@/components/operations/PlanForm";
import { TaskChecklist, type PhaseTasks } from "@/components/operations/TaskChecklist";
import type { SearchParams } from "@/lib/filters";
import { fmtEurCompact } from "@/lib/format";
import { MILESTONES, PHASES, appliesTo, peopleOf } from "@/lib/levees";
import {
  currentPhase,
  effectiveMilestones,
  getOperationTimelines,
  getStandardTasks,
  getTaskChecks,
  isLate,
  lateDays,
  todayParis,
  type EffectiveMilestone,
} from "@/lib/queries/levees";
import { countUnreadForMe } from "@/lib/queries/tickets";
import { savePlan } from "./actions";

export const metadata = { title: "Opérations — Portail Démo" };

const BASE = "/operations";
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const frDate = (d: string) => d.split("-").reverse().join("/");
const frShort = (d: string) =>
  new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
const shift = (d: string, days: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + days);
  return x.toISOString().slice(0, 10);
};

/** Fenêtres du Gantt : la vue par défaut sert le point hebdo (un peu de passé, surtout ce qui vient). */
const VUES = {
  "30": { label: "30 prochains jours", before: 10, after: 30 },
  "90": { label: "3 prochains mois", before: 30, after: 90 },
  tout: { label: "Tout l'historique", before: 0, after: 0 },
} as const;
type Vue = keyof typeof VUES;

function windowText(from: string | null, to: string | null): string {
  if (from && to) return `${frShort(from)} → ${frShort(to)}`;
  if (to) return `jusqu'au ${frShort(to)}`;
  if (from) return `depuis le ${frShort(from)}`;
  return "dates à planifier";
}

/** Prochain jalon non réalisé d'une opération : libellé, date prévue, échéance en clair, retard éventuel. */
function nextMilestone(ms: (EffectiveMilestone | null)[], phase: number, today: string) {
  const label = MILESTONES[phase].label;
  const m = ms[phase];
  const planned = m?.planned ?? null;
  if (!planned) return { label, planned, when: "date à planifier", late: false };
  if (isLate(m, today)) {
    const d = lateDays(m, today);
    return { label, planned, when: `en retard de ${d} jour${d > 1 ? "s" : ""}`, late: true };
  }
  const d = Math.round((Date.parse(planned) - Date.parse(today)) / 86_400_000);
  return { label, planned, when: d === 0 ? "aujourd'hui" : d === 1 ? "demain" : `dans ${d} jours`, late: false };
}

/** Rubrique Opérations : Gantt des levées, où en est chaque opération, jalons et tâches d'une opération. */
export default async function OperationsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { user } = await requireView("/operations");
  const sp = await searchParams;
  const today = todayParis();
  const [timelines, checks, standard, unread] = await Promise.all([
    getOperationTimelines(),
    getTaskChecks(),
    getStandardTasks(),
    countUnreadForMe(user.id, user.email),
  ]);
  const vue: Vue = one(sp.vue) in VUES ? (one(sp.vue) as Vue) : "30";

  // Fenêtre du Gantt et opérations qui la croisent (les opérations à planifier restent visibles)
  const bars = timelines.map((o) => ({ o, b: barOf(o, today) }));
  let from = shift(today, -VUES[vue].before);
  let to = shift(today, VUES[vue].after);
  if (vue === "tout") {
    const dated = bars.filter((x) => x.b.start);
    from = shift([today, ...dated.map((x) => x.b.start!)].sort()[0], -7);
    to = shift([today, ...dated.map((x) => x.b.end!)].sort().at(-1)!, 14);
  }
  const visible = bars
    .filter(({ o, b }) => (b.start ? b.start <= to && b.end! >= from : o.status !== "SUBSCRIPTION_ENDED"))
    .map((x) => x.o);
  const hidden = timelines.length - visible.length;

  // Ordre du jour du point hebdo : opérations de la période encore actives, du prochain jalon le plus proche au plus
  // lointain (les retards d'abord, puisque leur date est passée ; sans date en dernier)
  const kindOf = (o: (typeof timelines)[number]) => (o.plan?.kind === "publique" ? "publique" : "privee");
  const agenda = visible
    .map((o) => {
      const ms = effectiveMilestones(o);
      const pending = ms.some((m) => m?.planned && !m.done && m.planned >= shift(today, -30));
      if (o.status === "SUBSCRIPTION_ENDED" && !pending) return null;
      const phase = currentPhase(ms, today);
      if (phase == null) return null;
      const tasks = standard.filter((t) => t.phase === phase && appliesTo(t, kindOf(o)));
      const done = tasks.filter((t) => checks.get(o.id)?.has(t.id)).length;
      return { o, phase, next: nextMilestone(ms, phase, today), tasks: tasks.length, done };
    })
    .filter((x): x is NonNullable<typeof x> => x != null)
    .sort((a, b) => (a.next.planned ?? "9999").localeCompare(b.next.planned ?? "9999") || a.o.name.localeCompare(b.o.name));

  const selected = timelines.find((o) => o.id === one(sp.op)) ?? agenda[0]?.o ?? visible[0] ?? timelines[0];
  const link = (params: Record<string, string | null>, hash = "") => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ vue: vue === "30" ? null : vue, op: selected?.id ?? null, ...params })) if (v) u.set(k, v);
    return `${BASE}?${u}${hash}`;
  };

  // Détail de l'opération choisie
  const selMs = selected ? effectiveMilestones(selected) : [];
  const selPhase = selected ? currentPhase(selMs, today) : null;
  const kind = selected ? kindOf(selected) : "privee";
  const pos = agenda.findIndex((a) => a.o.id === selected?.id);
  const prev = pos > 0 ? agenda[pos - 1].o : null;
  const nextOp = pos >= 0 && pos < agenda.length - 1 ? agenda[pos + 1].o : null;
  const phases: PhaseTasks[] = PHASES.map((p, i) => ({
    index: i,
    label: p.label,
    color: p.color,
    goal: `Jusqu'au jalon : ${MILESTONES[i].label.toLowerCase()}.`,
    when: windowText(i > 0 ? (selMs[i - 1]?.date ?? null) : null, selMs[i]?.date ?? null),
    state: selPhase == null || i < selPhase ? "past" : i === selPhase ? "current" : "future",
    tasks: standard.filter((t) => t.phase === i && appliesTo(t, kind)),
  }));

  return (
    <section>
      <span className="eyebrow">Opérations</span>
      <h1>Planning des levées.</h1>
      <p className="subtitle">Ce qui vient d&apos;être bouclé, ce qui est en retard et ce qui arrive, opération par opération.</p>
      <OperationsTabs current="/operations" unread={unread} />

      <div className="op-gantt-head">
        <h2 className="section-title">Calendrier des opérations.</h2>
        <nav className="pv-sort" aria-label="Période du calendrier">
          {(Object.keys(VUES) as Vue[]).map((k) => (
            <Link key={k} href={link({ vue: k === "30" ? null : k })} className={k === vue ? "pv-sort-item pv-sort-active" : "pv-sort-item"}>
              {VUES[k].label}
            </Link>
          ))}
        </nav>
      </div>
      <div className="chart-card op-gantt">
        <Gantt ops={visible} today={today} from={from} to={to} selected={selected?.id ?? ""} hrefFor={(id) => link({ op: id }, "#operation")} />
        {hidden > 0 && (
          <p className="section-note">
            {hidden} opération{hidden > 1 ? "s" : ""} hors de la période, masquée{hidden > 1 ? "s" : ""}.
          </p>
        )}
      </div>

      <h2 className="section-title">Ordre du jour.</h2>
      <p className="section-note op-agenda-note">
        Les opérations de la période, du prochain jalon le plus proche au plus lointain. Cliquez pour passer en revue ses tâches.
      </p>
      {agenda.length === 0 ? (
        <div className="card-empty">Aucune opération en cours ni planifiée sur la période.</div>
      ) : (
        <ol className="op-agenda">
          {agenda.map(({ o, phase, next, tasks, done }, i) => {
            const cls = ["op-agenda-row", next.late && "op-agenda-late", o.id === selected?.id && "op-agenda-active"].filter(Boolean).join(" ");
            return (
              <li key={o.id}>
                <Link href={link({ op: o.id }, "#operation")} className={cls}>
                  <span className="op-agenda-rank">{i + 1}</span>
                  <span className="op-agenda-date">
                    <strong>{next.planned ? frShort(next.planned) : "—"}</strong>
                    <span>{next.when}</span>
                  </span>
                  <span className="op-agenda-main">
                    <span className="op-now-name">{o.name}</span>
                    <span className="op-agenda-ms">{next.label}</span>
                  </span>
                  <span className="op-agenda-side">
                    <span className="op-phase" style={{ borderColor: PHASES[phase].color }}>
                      <span className="key" style={{ background: PHASES[phase].color }} />
                      {PHASES[phase].label}
                    </span>
                    {tasks > 0 && (
                      <span className={done === tasks ? "op-agenda-tasks op-agenda-tasks-ok" : "op-agenda-tasks"}>
                        {done} / {tasks} tâche{tasks > 1 ? "s" : ""} de la phase
                      </span>
                    )}
                  </span>
                  <span className="op-agenda-go" aria-hidden="true">→</span>
                </Link>
              </li>
            );
          })}
        </ol>
      )}

      {selected && (
        <>
          <div className="op-detail-title" id="operation">
            <h2 className="section-title">
              {pos >= 0 && <span className="op-agenda-rank">{pos + 1}</span>}
              {selected.name}.
            </h2>
            {pos >= 0 && (
              <nav className="op-step" aria-label="Opération précédente ou suivante">
                {prev ? <Link href={link({ op: prev.id }, "#operation")} className="btn-secondary btn-pill-link">← {prev.name}</Link> : <span />}
                <span className="op-step-count">{pos + 1} / {agenda.length}</span>
                {nextOp ? <Link href={link({ op: nextOp.id }, "#operation")} className="btn-secondary btn-pill-link">{nextOp.name} →</Link> : <span />}
              </nav>
            )}
          </div>
          <div className="op-detail-head">
            <OperationPicker action={`${BASE}#operation`} options={timelines} value={selected.id} extra={vue === "30" ? undefined : { vue }} />
            <span className="lv-meta-text">
              Cible {selected.target > 0 ? fmtEurCompact(selected.target) : "non renseignée"}
              {selPhase != null && ` · phase en cours : ${PHASES[selPhase].label.toLowerCase()}`}
            </span>
            <Link href={`/dashboards/levees?op=${selected.id}`} className="btn-link">Tableau de bord de la levée →</Link>
          </div>

          <div className="op-detail">
            <div className="chart-card">
              <h3 className="chart-title">Jalons.</h3>
              <p className="chart-text">Dates prévues à fixer ensemble, dates réalisées au fil de l&apos;eau.</p>
              <PlanForm key={selected.id} action={savePlan} operationId={selected.id} plan={selected.plan} deduced={selected.observed} today={today} />
            </div>
            <div className="op-standard">
              <div className="op-tasks-head">
                <h3 className="chart-title">Tâches.</h3>
                {user.role === "admin" && <Link href="/admin/taches" className="btn-secondary btn-pill-link">Modifier les tâches →</Link>}
              </div>
              <p className="chart-text">
                Le standard d&apos;une levée {kind === "privee" ? "privée" : "publique"}, phase par phase. Cochez ce qui est fait : la tâche passe en retrait.
              </p>
              <TaskChecklist
                key={selected.id}
                operationId={selected.id}
                phases={phases}
                checked={[...(checks.get(selected.id) ?? [])]}
                people={[...new Set(standard.filter((t) => appliesTo(t, kind)).flatMap((t) => peopleOf(t.who)))]}
              />
            </div>
          </div>
        </>
      )}

      <p className="footnote">
        Dates réalisées : saisies ici, sinon déduites des souscriptions Hub (première pré-souscription, première
        signature, allocation atteinte, dernière validation d&apos;une opération terminée). Le standard des tâches est le
        même pour toutes les opérations, selon qu&apos;elles sont privées ou publiques{user.role === "admin" ? "" : " ; pour le faire évoluer, demandez-le à un administrateur"}.
      </p>
    </section>
  );
}
