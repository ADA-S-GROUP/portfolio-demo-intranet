"use client";

import { useState, useTransition } from "react";
import { toggleTask } from "@/app/(app)/operations/actions";
import { peopleOf, type Task } from "@/lib/levees";

export type PhaseTasks = {
  index: number;
  label: string;
  color: string;
  goal: string;
  when: string;
  state: "past" | "current" | "future";
  tasks: Task[];
};

/**
 * Tâches standard d'une opération, phase par phase, à cocher. Une tâche cochée passe en retrait pour laisser voir
 * ce qui reste à faire. La phase en cours est ouverte, les autres repliées (compteur de tâches restantes, en rouge sur une phase passée).
 */
export function TaskChecklist({ operationId, phases, checked, people }: { operationId: string; phases: PhaseTasks[]; checked: string[]; people: string[] }) {
  const [done, setDone] = useState(() => new Set(checked));
  const [who, setWho] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();

  const toggle = (id: string, value: boolean) => {
    setDone((cur) => {
      const next = new Set(cur);
      if (value) next.add(id);
      else next.delete(id);
      return next;
    });
    start(async () => {
      const r = await toggleTask(operationId, id, value);
      if (r.error) {
        setError(r.error);
        setDone((cur) => {
          const next = new Set(cur);
          if (value) next.delete(id);
          else next.add(id);
          return next;
        });
      } else setError(null);
    });
  };

  return (
    <div className="tasks">
      <nav className="pv-sort" aria-label="Filtrer par personne">
        <button type="button" onClick={() => setWho(null)} className={who ? "pv-sort-item" : "pv-sort-item pv-sort-active"}>Tout le monde</button>
        {people.map((p) => (
          <button key={p} type="button" onClick={() => setWho(p)} className={who === p ? "pv-sort-item pv-sort-active" : "pv-sort-item"}>{p}</button>
        ))}
      </nav>
      {error && <p className="msg msg-error" role="alert">{error}</p>}
      <div className="op-phases">
        {phases.map((p) => {
          const tasks = p.tasks.filter((t) => !who || peopleOf(t.who).includes(who));
          const nDone = tasks.filter((t) => done.has(t.id)).length;
          const left = tasks.length - nDone;
          return (
            <details key={p.index} className={`op-phase-block op-phase-${p.state}`} open={p.state === "current"}>
              <summary className="op-phase-head">
                <span className="key" style={{ background: p.color }} />
                <span className="op-phase-name">{p.label}</span>
                {p.state === "current" && <span className="pill pill-gold">En cours</span>}
                <span className={left > 0 && p.state === "past" ? "op-phase-count op-phase-count-late" : "op-phase-count"}>
                  {tasks.length === 0 ? "—" : left === 0 ? "✓ tout est fait" : `${left} à faire${nDone > 0 ? ` sur ${tasks.length}` : ""}`}
                </span>
                <span className="op-phase-dates">{p.when}</span>
              </summary>
              <p className="op-phase-goal">{p.goal}</p>
              {tasks.length === 0 ? (
                <p className="op-none">{who ? `Rien pour ${who} dans cette phase.` : "Aucune tâche standard."}</p>
              ) : (
                <ul className="op-tasks">
                  {tasks.map((t) => {
                    const isDone = done.has(t.id);
                    return (
                      <li key={t.id} className={isDone ? "op-task op-task-done" : "op-task"}>
                        <label className="op-task-check">
                          <input type="checkbox" checked={isDone} onChange={(e) => toggle(t.id, e.target.checked)} />
                          <span className="op-task-action">{t.action}</span>
                        </label>
                        <span className="op-task-meta">
                          {t.who.length > 0 && <span className="op-who">{t.who.join(", ")}</span>}
                          {t.tool.length > 0 && <span className="op-tool">{t.tool.join(", ")}</span>}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </details>
          );
        })}
      </div>
    </div>
  );
}
