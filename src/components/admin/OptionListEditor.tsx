"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addOption, moveOption, removeOption, renameOption, type OptionResult } from "@/app/(app)/admin/listes/actions";
import { OPTION_LISTS, OPTION_MAX_LENGTH, hasUses, usesLabel, type OptionItem, type OptionListKey } from "@/lib/optionLists";

type Run = (fn: () => Promise<OptionResult>) => Promise<OptionResult>;

function OptionRow({ list, item, first, last, run, pending }: { list: OptionListKey; item: OptionItem; first: boolean; last: boolean; run: Run; pending: boolean }) {
  const [draft, setDraft] = useState(item.label);
  const [armed, setArmed] = useState(false);
  const dirty = draft.trim() !== item.label;
  const blocked = OPTION_LISTS[list].removeInUse === "block" && item.uses > 0;

  // Un clic sur la croix arme le retrait ; sans second clic, il se désarme.
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);

  const rename = () => dirty && run(() => renameOption(list, item.label, draft));

  return (
    <li className="ol-row">
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            rename();
          }
          if (e.key === "Escape") setDraft(item.label);
        }}
        maxLength={OPTION_MAX_LENGTH}
        aria-label={`Nom de l'option ${item.label}`}
        disabled={pending}
      />
      <span className="ol-uses">{!hasUses(list) ? "" : item.uses > 0 ? usesLabel(list, item.uses) : "inutilisée"}</span>
      <span className="te-actions">
        {dirty && (
          <button type="button" className="btn-primary btn-small" onClick={rename} disabled={pending}>Renommer</button>
        )}
        <button type="button" className="te-icon" onClick={() => run(() => moveOption(list, item.label, "up"))} disabled={pending || first} aria-label="Monter" title="Monter">↑</button>
        <button type="button" className="te-icon" onClick={() => run(() => moveOption(list, item.label, "down"))} disabled={pending || last} aria-label="Descendre" title="Descendre">↓</button>
        <button
          type="button"
          className={armed ? "ms-del ms-del-armed" : "te-icon te-del"}
          onClick={() => {
            if (!armed) return setArmed(true);
            setArmed(false);
            run(() => removeOption(list, item.label));
          }}
          disabled={pending || blocked}
          aria-label={armed ? `Confirmer le retrait de ${item.label}` : `Retirer ${item.label}`}
          title={blocked ? `Utilisée par ${usesLabel(list, item.uses)} : renommez-la, ou changez d'abord leur type` : armed ? "Cliquez encore pour confirmer" : "Retirer de la liste"}
        >
          {armed ? `Retirer${item.uses > 0 ? ` de ${usesLabel(list, item.uses)}` : ""} ?` : "✕"}
        </button>
      </span>
    </li>
  );
}

/**
 * Édition d'une liste d'options : renommer (la valeur change partout où elle est utilisée), réordonner, retirer, ajouter.
 * La même vue sert dans Administration › Listes d'options et dans la fenêtre « Modifier les options… » des listes déroulantes.
 */
export function OptionListEditor({ list, items, onAdded, autoFocus }: { list: OptionListKey; items: OptionItem[]; onAdded?: (label: string) => void; autoFocus?: boolean }) {
  const router = useRouter();
  const [msg, setMsg] = useState<OptionResult>({});
  const [draft, setDraft] = useState("");
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (autoFocus) input.current?.focus();
  }, [autoFocus]);

  const run: Run = (fn) =>
    new Promise((resolve) =>
      start(async () => {
        const r = await fn();
        setMsg(r);
        router.refresh();
        resolve(r);
      }),
    );

  const add = async () => {
    if (!draft.trim()) return;
    const r = await run(() => addOption(list, draft));
    if (!r.error) {
      setDraft("");
      if (r.label) onAdded?.(r.label);
    }
  };

  return (
    <div className="ol">
      <ul className="te-list">
        {items.map((it, i) => (
          <OptionRow key={it.label} list={list} item={it} first={i === 0} last={i === items.length - 1} run={run} pending={pending} />
        ))}
        {items.length === 0 && <li className="ol-row ol-none">Aucune option pour l&apos;instant.</li>}
        <li className="ol-row te-new">
          <input
            ref={input}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
            }}
            placeholder="Nouvelle option…"
            aria-label="Nouvelle option"
            maxLength={OPTION_MAX_LENGTH}
            disabled={pending}
          />
          <span />
          <span className="te-actions">
            <button type="button" className="btn-secondary" onClick={add} disabled={pending || !draft.trim()}>+ Ajouter</button>
          </span>
        </li>
      </ul>
      <div className="te-msg" aria-live="polite">
        {msg.error && <p className="msg msg-error" role="alert">{msg.error}</p>}
        {msg.info && !msg.error && <p className="msg msg-info" role="status">{msg.info}</p>}
      </div>
    </div>
  );
}
