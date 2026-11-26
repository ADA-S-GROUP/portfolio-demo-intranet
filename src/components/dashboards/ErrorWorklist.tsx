"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { loadOpenIssues, loadResolutions, reopenResolution, resolveErrors } from "@/app/(app)/dashboards/erreurs/actions";
import { fmtInt } from "@/lib/format";
import type { OpenGroup, OpenIssue, Resolution } from "@/lib/queries/errors";
import {
  entityUrl, executionUrl, LEVEL_HELP, LEVEL_LABEL, reasonLabel, RESOLUTION_REASONS, systemLabel, type Level,
} from "@/lib/stack";

/** « 2026-10-27T14:05 » → « 27/10 14:05 ». */
const frStamp = (s: string | null) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)} ${s.slice(11, 16)}` : "–");
const plural = (n: number, one: string, many = `${one}s`) => `${fmtInt(n)} ${n > 1 ? many : one}`;
const LEVEL_TITLE: Record<Level, string> = { critical: "Critiques", error: "Erreurs", warning: "Alertes", info: "Infos" };
const ORDER: Level[] = ["critical", "error", "warning"];

type Viewer = { id: string; admin: boolean };

/**
 * Stack & erreurs › « À traiter » : les problèmes ouverts en trois niveaux repliés (niveau → flux → code), puis les
 * objets d'un code chargés à l'ouverture, 10 par 10 (Server Action loadOpenIssues). Chaque problème, ou tout un code,
 * se marque résolu avec un motif ; l'onglet « Résolues » garde l'historique (qui, quand, pourquoi, revenu ou non).
 */
export function ErrorWorklist({ groups, tools, resolutions, viewer }: { groups: OpenGroup[]; tools: string[]; resolutions: number; viewer: Viewer }) {
  const [tab, setTab] = useState<"open" | "resolved">("open");
  const open = groups.reduce((s, g) => s + g.issues, 0);
  return (
    <div className="ew">
      <div className="presets ew-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "open"} className={tab === "open" ? "preset-active" : undefined} onClick={() => setTab("open")}>
          À traiter <span className="ew-tab-count">{fmtInt(open)}</span>
        </button>
        <button type="button" role="tab" aria-selected={tab === "resolved"} className={tab === "resolved" ? "preset-active" : undefined} onClick={() => setTab("resolved")}>
          Résolues <span className="ew-tab-count">{fmtInt(resolutions)}</span>
        </button>
      </div>
      {tab === "open" ? <OpenTree groups={groups} tools={tools} /> : <ResolvedList viewer={viewer} />}
    </div>
  );
}

function OpenTree({ groups, tools }: { groups: OpenGroup[]; tools: string[] }) {
  if (groups.length === 0) return <div className="card-empty">Rien à traiter sur ces filtres. 🎉</div>;
  return (
    <div className="kyc-lists">
      {ORDER.map((level) => {
        const mine = groups.filter((g) => g.level === level);
        if (mine.length === 0) return null;
        const systems = [...new Set(mine.map((g) => g.system))];
        const issues = mine.reduce((s, g) => s + g.issues, 0);
        const back = mine.reduce((s, g) => s + g.back, 0);
        return (
          <details key={level} className="kyc-list ew-level" open={level !== "warning"}>
            <summary>
              <LevelPill level={level} />
              <span className="kyc-list-title">{LEVEL_TITLE[level]}</span>
              <span className="kyc-list-count">{fmtInt(issues)}</span>
              <span className="kyc-list-hint">
                {plural(systems.length, "flux", "flux")} · {plural(mine.length, "code")}
                {back > 0 && <> · <span className="ew-back-text">dont {plural(back, "revenu")}</span></>}
                {" · "}{LEVEL_HELP[level]}
              </span>
            </summary>
            <div className="kyc-list-body ew-systems">
              {systems.map((system) => {
                const codes = mine.filter((g) => g.system === system);
                const n = codes.reduce((s, g) => s + g.issues, 0);
                return (
                  <details key={system} className="ew-flux" open={systems.length === 1}>
                    <summary>
                      <span className="ew-flux-name">{systemLabel(system)}</span>
                      {systemLabel(system) !== system && <span className="er-code ew-dim">{system}</span>}
                      <span className="kyc-list-count">{fmtInt(n)}</span>
                      <span className="kyc-list-hint">{plural(codes.length, "code")}</span>
                    </summary>
                    <div className="ew-codes">
                      {codes.map((g) => <CodeRow key={`${g.system}|${g.code}`} group={g} tools={tools} />)}
                    </div>
                  </details>
                );
              })}
            </div>
          </details>
        );
      })}
    </div>
  );
}

function CodeRow({ group, tools }: { group: OpenGroup; tools: string[] }) {
  const [opened, setOpened] = useState(false);
  const [resolving, setResolving] = useState(false);
  return (
    <details className="ew-code" onToggle={(e) => (e.currentTarget as HTMLDetailsElement).open && setOpened(true)}>
      <summary>
        <span className="er-code ew-code-name">{group.code || "(sans code)"}</span>
        <span className="ew-code-count">
          {plural(group.issues, "objet")}
          {group.back > 0 && <span className="ew-back"> · {fmtInt(group.back)} revenu{group.back > 1 ? "s" : ""}</span>}
        </span>
        <span className="ew-code-when">{frStamp(group.lastSeen)}</span>
        <span className="ew-code-msg" title={group.sample ?? undefined}>{group.sample ?? "–"}</span>
      </summary>
      <div className="ew-code-body">
        <div className="ew-code-bar">
          <span className="cell-sub">
            Vu depuis le {frStamp(group.firstSeen)}{group.workflow && <> · {group.workflow}</>}
          </span>
          {!resolving && (
            <button type="button" className="btn-link" onClick={() => setResolving(true)}>
              Tout marquer résolu ({fmtInt(group.issues)}) →
            </button>
          )}
        </div>
        {resolving && (
          <ResolveForm
            target={{ scope: "code", system: group.system, code: group.code, entityType: "", entityId: "" }}
            what={`les ${plural(group.issues, "problème")} du code ${group.code || "(sans code)"}`}
            onCancel={() => setResolving(false)}
            onDone={() => setResolving(false)}
          />
        )}
        {opened && <IssueList group={group} tools={tools} />}
      </div>
    </details>
  );
}

const keyOf = (i: Pick<OpenIssue, "entityType" | "entityId">) => `${i.entityType}|${i.entityId}`;

function IssueList({ group, tools }: { group: OpenGroup; tools: string[] }) {
  const [rows, setRows] = useState<OpenIssue[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [error, setError] = useState(false);
  const [done, setDone] = useState<Set<string>>(new Set());
  const [pending, start] = useTransition();

  const more = (offset: number) => {
    setError(false);
    start(async () => {
      try {
        const page = await loadOpenIssues({ system: group.system, code: group.code, level: group.level }, tools, offset);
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

  if (error && rows.length === 0) return <div className="card-empty">Impossible de charger les objets. Refermez puis rouvrez pour réessayer.</div>;
  if (total === null) return <div className="card-empty">Chargement…</div>;
  if (total === 0) return <div className="card-empty">Plus rien à traiter ici.</div>;
  const rest = total - rows.length;
  return (
    <div className="ew-issues">
      {rows.map((r) => (
        <IssueRow key={keyOf(r)} group={group} issue={r} resolved={done.has(keyOf(r))} onResolved={() => setDone((s) => new Set(s).add(keyOf(r)))} />
      ))}
      <p className="cell-sub ew-foot">
        {fmtInt(rows.length)} sur {fmtInt(total)}
        {rest > 0 && (
          <>
            {" · "}
            <button type="button" className="btn-link" disabled={pending} onClick={() => more(rows.length)}>
              {pending ? "Chargement…" : `Afficher ${Math.min(rest, 10)} de plus`}
            </button>
          </>
        )}
        {error && " · Échec du chargement, réessayez."}
      </p>
    </div>
  );
}

function IssueRow({ group, issue, resolved, onResolved }: { group: OpenGroup; issue: OpenIssue; resolved: boolean; onResolved: () => void }) {
  const [full, setFull] = useState(false);
  const [resolving, setResolving] = useState(false);
  const eu = entityUrl(issue.entityType || null, issue.entityId || null);
  const xu = executionUrl(issue.executionId, issue.details);
  return (
    <div className={`ew-issue${resolved ? " ew-issue-done" : ""}`}>
      <div className="ew-issue-main">
        <div className="ew-issue-obj">
          {issue.entityId ? (
            eu ? <a href={eu} target="_blank" rel="noreferrer">{issue.entityType} ↗</a> : <span className="er-code" title={issue.entityType}>{issue.entityId}</span>
          ) : (
            <span className="ew-dim">Sans objet</span>
          )}
          {issue.back && <span className="ew-badge" title={`Résolu le ${frStamp(issue.resolvedAt)}, revu depuis`}>Revenu</span>}
        </div>
        <div className="ew-issue-when">
          {frStamp(issue.lastSeen)}
          <span className="cell-sub">depuis le {frStamp(issue.firstSeen)} · {plural(issue.days, "jour")}</span>
        </div>
        <div className="ew-issue-text">
          <button type="button" className={`ew-msg${full ? " ew-msg-full" : ""}`} onClick={() => setFull((v) => !v)} title={full ? "Replier" : "Afficher tout le message"}>
            {issue.message ?? "(pas de message)"}
          </button>
          <span className="cell-sub">
            {issue.workflow ?? "–"}
            {issue.executionId && <> · exécution {xu ? <a href={xu} target="_blank" rel="noreferrer">{issue.executionId} ↗</a> : issue.executionId}</>}
          </span>
        </div>
        <div className="ew-issue-act">
          {resolved ? (
            <span className="ew-ok">Résolu ✓</span>
          ) : (
            !resolving && <button type="button" className="btn-secondary" onClick={() => setResolving(true)}>Résolu…</button>
          )}
        </div>
      </div>
      {resolving && !resolved && (
        <ResolveForm
          target={{ scope: "issue", system: group.system, code: group.code, entityType: issue.entityType, entityId: issue.entityId }}
          what={issue.entityId ? `ce problème (${issue.entityType || "objet"} ${issue.entityId.slice(0, 12)}…)` : "ce problème"}
          onCancel={() => setResolving(false)}
          onDone={() => {
            setResolving(false);
            onResolved();
          }}
        />
      )}
    </div>
  );
}

type Target = { scope: "issue" | "code"; system: string; code: string; entityType: string; entityId: string };

function ResolveForm({ target, what, onCancel, onDone }: { target: Target; what: string; onCancel: () => void; onDone: () => void }) {
  const router = useRouter();
  const [reason, setReason] = useState<string>("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const chosen = RESOLUTION_REASONS.find((r) => r.key === reason);

  const submit = () => {
    setError(null);
    start(async () => {
      const r = await resolveErrors({ ...target, reason, note });
      if (!r.ok) {
        setError(r.error);
        return;
      }
      onDone();
      router.refresh();
    });
  };

  return (
    <div className="ew-resolve">
      <p className="ew-resolve-title">Marquer résolu {what}.</p>
      <div className="ew-reasons" role="radiogroup" aria-label="Motif">
        {RESOLUTION_REASONS.map((r) => (
          <button
            key={r.key}
            type="button"
            role="radio"
            aria-checked={reason === r.key}
            className={`ew-reason${reason === r.key ? " ew-reason-on" : ""}${r.outOfHands ? " ew-reason-out" : ""}`}
            onClick={() => setReason(r.key)}
            title={r.help}
          >
            {r.label}
          </button>
        ))}
      </div>
      {chosen && <p className="cell-sub">{chosen.help}</p>}
      <textarea
        className="ew-note"
        rows={2}
        maxLength={2000}
        placeholder={reason === "other" ? "Motif (obligatoire)" : "Note (facultative) : ce qui a été fait, la cause…"}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <div className="ew-resolve-bar">
        <button type="button" className="btn-primary btn-small" disabled={pending || !reason} onClick={submit}>
          {pending ? "Enregistrement…" : "Marquer résolu →"}
        </button>
        <button type="button" className="btn-link" onClick={onCancel} disabled={pending}>Annuler</button>
        {error && <span className="msg msg-error">{error}</span>}
      </div>
      <p className="cell-sub ew-resolve-hint">
        Une correction de fond qui évitera que l&apos;erreur revienne (contrôle du formulaire, retry…) ? Notez-la aussi avec
        « Noter une action » (crayon en bas à droite) pour en suivre l&apos;effet.
      </p>
    </div>
  );
}

function ResolvedList({ viewer }: { viewer: Viewer }) {
  const router = useRouter();
  const [rows, setRows] = useState<Resolution[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const more = (offset: number) => {
    setError(null);
    start(async () => {
      try {
        const page = await loadResolutions(offset);
        setRows((r) => (offset === 0 ? page : [...r, ...page]));
        setTotal(page[0]?.total ?? (offset === 0 ? 0 : total));
      } catch {
        setError("Impossible de charger l'historique.");
      }
    });
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => more(0), []);

  const reopen = (id: string) =>
    start(async () => {
      const r = await reopenResolution(id);
      if (!r.ok) {
        setError(r.error ?? "Échec.");
        return;
      }
      setRows((list) => list.filter((x) => x.id !== id));
      setTotal((t) => (t === null ? t : t - 1));
      router.refresh();
    });

  if (error && rows.length === 0) return <div className="card-empty">{error}</div>;
  if (total === null) return <div className="card-empty">Chargement…</div>;
  if (total === 0) return <div className="card-empty">Aucune résolution pour l&apos;instant : marquez un problème « Résolu… » dans « À traiter ».</div>;
  const rest = total - rows.length;
  return (
    <div className="ew-resolved">
      {rows.map((r) => {
        const eu = entityUrl(r.entityType || null, r.entityId || null);
        const by = r.byName?.trim() || r.byEmail?.split("@")[0] || "–";
        return (
          <div key={r.id} className="ew-res">
            <div className="ew-res-when">
              {frStamp(r.resolvedAt)}
              <span className="cell-sub">{by}</span>
            </div>
            <div className="ew-res-what">
              <span><LevelPill level={r.level} /> {systemLabel(r.system)} · <span className="er-code">{r.code || "(sans code)"}</span></span>
              <span className="cell-sub">
                {r.scope === "code"
                  ? `Tout le code : ${plural(r.issues, "problème")}`
                  : r.entityId
                    ? <>{eu ? <a href={eu} target="_blank" rel="noreferrer">{r.entityType} ↗</a> : <span className="er-code">{r.entityId}</span>}</>
                    : "Sans objet"}
              </span>
              {r.message && <span className="cell-sub ew-res-msg" title={r.message}>{r.message}</span>}
            </div>
            <div className="ew-res-why">
              <strong>{reasonLabel(r.reason)}</strong>
              {r.note && <span className="ew-res-note">{r.note}</span>}
            </div>
            <div className="ew-res-state">
              {r.backAt ? <span className="ew-badge" title="Revu dans les logs après la résolution">Revenu le {frStamp(r.backAt)}</span> : <span className="ew-ok">Pas revu</span>}
              {(viewer.admin || r.byId === viewer.id) && (
                <button type="button" className="btn-link" disabled={pending} onClick={() => reopen(r.id)} title="Annule la résolution : le problème repasse à traiter s'il a été vu ces 7 derniers jours">
                  Rouvrir
                </button>
              )}
            </div>
          </div>
        );
      })}
      <p className="cell-sub ew-foot">
        {fmtInt(rows.length)} sur {fmtInt(total)}
        {rest > 0 && (
          <>
            {" · "}
            <button type="button" className="btn-link" disabled={pending} onClick={() => more(rows.length)}>
              {pending ? "Chargement…" : `Afficher ${Math.min(rest, 10)} de plus`}
            </button>
          </>
        )}
        {error && ` · ${error}`}
      </p>
    </div>
  );
}

export function LevelPill({ level }: { level: Level }) {
  return <span className={`er-level er-level-${level}`} title={LEVEL_HELP[level]}>{LEVEL_LABEL[level]}</span>;
}
