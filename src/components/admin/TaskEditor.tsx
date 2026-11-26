"use client";

import { useState, useTransition } from "react";
import { createTask, deleteTask, moveTask, updateTask, type TaskInput, type TaskResult } from "@/app/(app)/admin/taches/actions";
import { OptionSelect } from "@/components/admin/OptionSelect";
import { PHASES, TASK_AUDIENCES, type Task } from "@/lib/levees";
import type { OptionLists } from "@/lib/optionLists";

const toInput = (t: Task): TaskInput => ({ phase: t.phase, action: t.action, who: t.who, tool: t.tool, audience: t.audience });
const BLANK = (phase: number): TaskInput => ({ phase, action: "", who: [], tool: [], audience: "both" });

type Shared = { options: Pick<OptionLists, "task_who" | "task_tool">; onMsg: (m: TaskResult) => void };

/** Les cinq champs d'une tâche, partagés par une ligne existante et la ligne d'ajout. */
function Fields({ draft, set, disabled, shared }: { draft: TaskInput; set: (patch: Partial<TaskInput>) => void; disabled: boolean; shared: Shared }) {
  return (
    <>
      <input className="te-action" value={draft.action} onChange={(e) => set({ action: e.target.value })} placeholder="Nom de la tâche" aria-label="Nom de la tâche" maxLength={300} disabled={disabled} />
      <select value={draft.phase} onChange={(e) => set({ phase: Number(e.target.value) })} aria-label="Phase" disabled={disabled}>
        {PHASES.map((p, i) => <option key={p.label} value={i}>{p.label}</option>)}
      </select>
      <OptionSelect list="task_who" label="Responsable" items={shared.options.task_who} values={draft.who} onChange={(who) => set({ who })} disabled={disabled} isAdmin />
      <OptionSelect list="task_tool" label="Outil" items={shared.options.task_tool} values={draft.tool} onChange={(tool) => set({ tool })} disabled={disabled} isAdmin />
      <select value={draft.audience} onChange={(e) => set({ audience: e.target.value })} aria-label="Type d'offre" disabled={disabled}>
        {TASK_AUDIENCES.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
      </select>
    </>
  );
}

function TaskRow({ task, first, last, shared }: { task: Task; first: boolean; last: boolean; shared: Shared }) {
  const { onMsg } = shared;
  const [draft, setDraft] = useState(() => toInput(task));
  const [pending, start] = useTransition();
  const dirty = JSON.stringify(draft) !== JSON.stringify(toInput(task));
  const run = (fn: () => Promise<TaskResult>) => start(async () => onMsg(await fn()));

  return (
    <li className="te-row">
      <Fields draft={draft} set={(p) => setDraft((d) => ({ ...d, ...p }))} disabled={pending} shared={shared} />
      <span className="te-actions">
        <button type="button" className="te-icon" onClick={() => run(() => moveTask(task.id, "up"))} disabled={pending || first} aria-label="Monter" title="Monter">↑</button>
        <button type="button" className="te-icon" onClick={() => run(() => moveTask(task.id, "down"))} disabled={pending || last} aria-label="Descendre" title="Descendre">↓</button>
        <button type="button" className="btn-primary btn-small" onClick={() => run(() => updateTask(task.id, draft))} disabled={pending || !dirty}>
          {pending ? "…" : "Enregistrer"}
        </button>
        <button
          type="button"
          className="te-icon te-del"
          onClick={() => {
            if (window.confirm(`Supprimer « ${task.action} » ? Elle disparaît de toutes les opérations, coches comprises.`)) run(() => deleteTask(task.id));
          }}
          disabled={pending}
          aria-label="Supprimer"
          title="Supprimer"
        >
          ✕
        </button>
      </span>
    </li>
  );
}

function NewRow({ phase, shared }: { phase: number; shared: Shared }) {
  const { onMsg } = shared;
  const [draft, setDraft] = useState(() => BLANK(phase));
  const [pending, start] = useTransition();
  const add = () =>
    start(async () => {
      const r = await createTask(draft);
      onMsg(r);
      if (!r.error) setDraft(BLANK(phase));
    });
  return (
    <li className="te-row te-new">
      <Fields draft={draft} set={(p) => setDraft((d) => ({ ...d, ...p }))} disabled={pending} shared={shared} />
      <span className="te-actions">
        <button type="button" className="btn-secondary" onClick={add} disabled={pending || !draft.action.trim()}>
          {pending ? "…" : "+ Ajouter"}
        </button>
      </span>
    </li>
  );
}

/** Édition du standard des tâches, phase par phase. Une ligne = une tâche, enregistrée ligne par ligne. */
export function TaskEditor({ tasks, options }: { tasks: Task[]; options: Shared["options"] }) {
  const [msg, setMsg] = useState<TaskResult>({});
  const shared: Shared = { options, onMsg: setMsg };

  return (
    <div className="te">
      <div className="te-msg" aria-live="polite">
        {msg.error && <p className="msg msg-error" role="alert">{msg.error}</p>}
        {msg.info && !msg.error && <p className="msg msg-info" role="status">{msg.info}</p>}
      </div>
      {PHASES.map((p, i) => {
        const rows = tasks.filter((t) => t.phase === i);
        return (
          <section key={p.label} className="te-phase">
            <h3 className="te-phase-title">
              <span className="key" style={{ background: p.color }} />
              {p.label}
              <span className="te-count">{rows.length} tâche{rows.length > 1 ? "s" : ""}</span>
            </h3>
            <ul className="te-list">
              {rows.map((t, k) => (
                <TaskRow key={`${t.id}|${JSON.stringify(toInput(t))}`} task={t} first={k === 0} last={k === rows.length - 1} shared={shared} />
              ))}
              <NewRow phase={i} shared={shared} />
            </ul>
          </section>
        );
      })}
    </div>
  );
}
