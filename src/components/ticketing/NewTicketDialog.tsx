"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { createTicket } from "@/app/(app)/operations/ticketing/actions";
import { QUESTION_MAX, keywords, type Person, type TicketItem } from "@/lib/tickets";
import { FilePicker, PeoplePicker, PriorityPicker, PriorityPill, formDataOf, pastedImages } from "./parts";

type Op = { id: string; name: string };

/**
 * Formulaire « Nouvelle question » (fenêtre) : question, pour qui, priorité, opération et pièces jointes facultatives.
 * « Posée par » = la personne connectée. Pendant la saisie, les questions proches déjà posées s'affichent : la réponse
 * existe peut-être.
 */
export function NewTicketDialog({
  open,
  onClose,
  onCreated,
  onOpenTicket,
  prefill,
  team,
  operations,
  tickets,
  me,
  meName,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
  onOpenTicket: (id: string) => void;
  prefill: string;
  team: Person[];
  operations: Op[];
  tickets: TicketItem[];
  me: string;
  meName: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const [question, setQuestion] = useState("");
  const [assignees, setAssignees] = useState<string[]>([]);
  const [priority, setPriority] = useState<number | null>(null);
  const [operation, setOperation] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      // Brouillon gardé d'une ouverture à l'autre ; une recherche sans résultat le pré-remplit.
      if (prefill) setQuestion(prefill);
      setError(null);
      d.showModal();
      // showModal donne le focus au premier bouton (la croix) : on le remet dans la question, curseur à la fin.
      requestAnimationFrame(() => {
        const f = field.current;
        if (f) {
          f.focus();
          f.setSelectionRange(f.value.length, f.value.length);
        }
      });
    }
    if (!open && d.open) d.close();
  }, [open, prefill]);

  // Questions proches : au moins deux mots significatifs en commun, celles qui ont une réponse d'abord.
  const similar = useMemo(() => {
    const words = keywords(question);
    if (words.size < 2) return [];
    return tickets
      .map((t) => {
        const kw = keywords(`${t.question} ${t.answer ?? ""}`);
        let n = 0;
        for (const w of words) if (kw.has(w)) n++;
        return { t, n };
      })
      .filter((x) => x.n >= 2)
      .sort((a, b) => Number(!!b.t.answer) - Number(!!a.t.answer) || b.n - a.n)
      .slice(0, 3)
      .map((x) => x.t);
  }, [question, tickets]);

  const reset = () => {
    setQuestion("");
    setAssignees([]);
    setPriority(null);
    setOperation("");
    setFiles([]);
    setError(null);
  };

  const submit = () =>
    start(async () => {
      if (!question.trim()) return setError("Écrivez votre question.");
      if (assignees.length === 0) return setError("Choisissez qui doit répondre.");
      if (priority == null) return setError("Choisissez une priorité.");
      const r = await createTicket(formDataOf({ question, priority: String(priority), operation, assignees }, files));
      if (r.error) return setError(r.error);
      reset();
      onCreated(r.id!);
    });

  return (
    <dialog
      ref={ref}
      className="dlg tk-dlg"
      onClose={onClose}
      onMouseDown={(e) => {
        if (e.target === ref.current && !pending) onClose();
      }}
      aria-labelledby="tk-new-title"
    >
      {open && (
        <form
          className="dlg-body tk-form"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="dlg-head">
            <div>
              <span className="eyebrow">Ticketing</span>
              <h2 id="tk-new-title" className="dlg-title">Nouvelle question.</h2>
            </div>
            <button type="button" className="te-icon" onClick={onClose} aria-label="Fermer" title="Fermer">✕</button>
          </div>

          <label className="tk-field">
            <span>Question</span>
            <textarea
              ref={field}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onPaste={(e) => {
                const imgs = pastedImages(e);
                if (imgs.length) setFiles((f) => [...f, ...imgs]);
              }}
              rows={4}
              maxLength={QUESTION_MAX}
              placeholder="Une seule question, formulée en entier. Pas « question sur la valo » mais « Quelle valo retenue pour l'Opération 11 au closing de mars ? »"
              required
            />
          </label>

          {similar.length > 0 && (
            <div className="tk-similar">
              <span className="tk-similar-title">Déjà posée ? Ces questions y ressemblent :</span>
              <ul>
                {similar.map((t) => (
                  <li key={t.id}>
                    <button type="button" className="tk-similar-item" onClick={() => onOpenTicket(t.id)}>
                      <PriorityPill value={t.priority} />
                      <span className="tk-similar-q">{t.question}</span>
                      <span className={t.answer ? "tk-state-done" : "tk-state-wait"}>{t.answer ? "Répondue →" : "En attente →"}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="tk-field">
            <span>Pour qui</span>
            <PeoplePicker team={team} value={assignees} onChange={setAssignees} me={me} />
            <span className="tk-field-help">La personne qui doit répondre : c&apos;est ce qui fait tomber la question dans sa pile.</span>
          </div>

          <div className="tk-field">
            <span>Priorité</span>
            <PriorityPicker value={priority} onChange={setPriority} name="tk-new-priority" />
            <span className="tk-field-help">Sur la conséquence, pas sur le ressenti.</span>
          </div>

          <div className="tk-row">
            <label className="tk-field filter">
              <span>Opération (facultatif)</span>
              <select value={operation} onChange={(e) => setOperation(e.target.value)}>
                <option value="">Général (hors opération)</option>
                {operations.map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
              </select>
            </label>
            <div className="tk-field">
              <span>Posée par</span>
              <span className="tk-asker">{meName} (vous)</span>
            </div>
          </div>

          <div className="tk-field">
            <span>Pièce jointe (facultatif)</span>
            <FilePicker files={files} onChange={setFiles} />
          </div>

          {error && <p className="msg msg-error" role="alert">{error}</p>}
          <div className="tk-form-actions">
            <button type="submit" className="btn-primary btn-small" disabled={pending}>
              {pending ? "Envoi…" : "Envoyer la question →"}
            </button>
            <button type="button" className="btn-link" onClick={onClose} disabled={pending}>Annuler</button>
            <span className="tk-field-help">Une vraie urgence à la minute reste sur Slack.</span>
          </div>
        </form>
      )}
    </dialog>
  );
}
