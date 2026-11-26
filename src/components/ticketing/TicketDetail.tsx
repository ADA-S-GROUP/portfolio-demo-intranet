"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  addAttachments,
  answerTicket,
  deleteAttachment,
  deleteTicket,
  markRead,
  updateTicket,
  type TicketResult,
} from "@/app/(app)/operations/ticketing/actions";
import { ANSWER_MAX, FILES, QUESTION_MAX, fmtSize, type Person, type TicketItem } from "@/lib/tickets";
import { FilePicker, PeoplePicker, PriorityPicker, fmtDayTime, formDataOf, pastedImages } from "./parts";

type Op = { id: string; name: string };

/**
 * Détail d'un ticket, ouvert sous sa ligne : la question entière et ses pièces jointes, puis la réponse (ou le champ
 * pour répondre). Celui qui a posé la question (ou un admin) peut la modifier ou la supprimer.
 */
export function TicketDetail({
  t,
  me,
  isAdmin,
  team,
  nameOf,
  operations,
  onUnread,
  onDeleted,
  onAnswered,
}: {
  t: TicketItem;
  me: string;
  isAdmin: boolean;
  team: Person[];
  nameOf: (email: string) => string;
  operations: Op[];
  onUnread: () => void;
  onDeleted: () => void;
  onAnswered: (answered: boolean) => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const canEdit = t.askedBy === me || isAdmin;
  const forMe = t.assignees.includes(me);
  // Le champ réponse s'ouvre d'office pour les destinataires ; les autres le déplient au besoin.
  const [answering, setAnswering] = useState(!t.answer && forMe);
  const [answer, setAnswer] = useState(t.answer ?? "");
  const [isPublic, setIsPublic] = useState(t.publicAnswer);
  const [answerFiles, setAnswerFiles] = useState<File[]>([]);
  const [copied, setCopied] = useState(false);

  const run = (fn: () => Promise<TicketResult>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      setError(r.error ?? null);
      if (!r.error) {
        after?.();
        router.refresh();
      }
    });

  const sendAnswer = () =>
    run(
      async () => {
        const r = await answerTicket(t.id, { answer, publicAnswer: isPublic });
        if (r.error || answerFiles.length === 0) return r;
        return addAttachments(t.id, formDataOf({}, answerFiles));
      },
      () => {
        setAnswerFiles([]);
        setAnswering(!answer.trim());
        onAnswered(!!answer.trim());
      },
    );

  const copyLink = async () => {
    const url = `${window.location.origin}/operations/ticketing?t=${t.id}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      window.prompt("Copiez le lien :", url);
    }
  };

  return (
    <div className="tk-body">
      {editing ? (
        <EditQuestion t={t} team={team} operations={operations} me={me} pending={pending} onCancel={() => setEditing(false)} onSave={(input) => run(() => updateTicket(t.id, input), () => setEditing(false))} />
      ) : (
        <>
          <p className="tk-facts">
            Posée par <strong>{nameOf(t.askedBy)}</strong> le {fmtDayTime(t.createdAt)} · pour{" "}
            <strong>{t.assignees.map(nameOf).join(", ") || "personne"}</strong> · {t.operationName ?? "Général (hors opération)"}
          </p>
        </>
      )}

      {t.attachments.length > 0 && (
        <ul className="tk-attachments">
          {t.attachments.map((a) => (
            <li key={a.id}>
              <a href={`/api/tickets/pieces/${a.id}`} target="_blank" rel="noopener noreferrer" className="tk-attachment">
                📎 {a.filename}
              </a>
              <span className="tk-attachment-meta">
                {fmtSize(a.size)} · {nameOf(a.uploadedBy)}
              </span>
              {(a.uploadedBy === me || isAdmin) && (
                <button
                  type="button"
                  className="tk-file-x"
                  aria-label={`Retirer ${a.filename}`}
                  title="Retirer la pièce jointe"
                  disabled={pending}
                  onClick={() => confirm(`Retirer « ${a.filename} » ?`) && run(() => deleteAttachment(a.id))}
                >
                  ✕
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {t.answer && !answering ? (
        <div className="tk-answer">
          <div className="tk-answer-head">
            <span>
              Réponse de <strong>{t.answeredBy ? nameOf(t.answeredBy) : "—"}</strong>
              {t.answeredAt && <> · {fmtDayTime(t.answeredAt)}</>}
            </span>
            <span className={t.publicAnswer ? "tk-public tk-public-on" : "tk-public"}>
              {t.publicAnswer ? "Publiable en externe" : "Interne"}
            </span>
          </div>
          <p className="tk-answer-text">{t.answer}</p>
          <button type="button" className="btn-link" onClick={() => setAnswering(true)}>Modifier la réponse</button>
        </div>
      ) : !answering ? (
        <p className="tk-waiting">
          En attente de la réponse de <strong>{t.assignees.map((e) => (e === me ? "vous" : nameOf(e))).join(", ") || "personne"}</strong>.{" "}
          <button type="button" className="btn-link" onClick={() => setAnswering(true)}>Répondre →</button>
        </p>
      ) : (
        <div className="tk-answer tk-answer-form">
          <label className="tk-field">
            <span>{t.answer ? "Modifier la réponse" : forMe ? "Votre réponse" : "Répondre"}</span>
            <textarea
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              onPaste={(e) => {
                const imgs = pastedImages(e);
                if (imgs.length) setAnswerFiles((f) => [...f, ...imgs]);
              }}
              rows={3}
              maxLength={ANSWER_MAX}
              placeholder="La réponse remonte chez la personne qui a posé la question, et reste pour la suite."
            />
          </label>
          <label className="tk-check">
            <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
            Publiable en externe
            <span className="tk-field-help">La réponse peut être reprise telle quelle devant un investisseur. Décochée, elle reste interne.</span>
          </label>
          <FilePicker files={answerFiles} onChange={setAnswerFiles} label="Joindre un fichier à la réponse" />
          <div className="tk-form-actions">
            <button type="button" className="btn-primary btn-small" disabled={pending || (!answer.trim() && !t.answer)} onClick={sendAnswer}>
              {t.answer ? (answer.trim() ? "Enregistrer la réponse →" : "Retirer la réponse") : "Envoyer la réponse →"}
            </button>
            {(t.answer || !forMe) && (
              <button
                type="button"
                className="btn-link"
                onClick={() => {
                  setAnswer(t.answer ?? "");
                  setIsPublic(t.publicAnswer);
                  setAnswerFiles([]);
                  setAnswering(false);
                }}
              >
                Annuler
              </button>
            )}
          </div>
        </div>
      )}

      {error && <p className="msg msg-error" role="alert">{error}</p>}

      <div className="tk-actions">
        <button type="button" className="btn-link" onClick={copyLink}>{copied ? "Lien copié ✓" : "Copier le lien"}</button>
        <button type="button" className="btn-link" disabled={pending} onClick={() => run(() => markRead(t.id, false), onUnread)}>
          Marquer comme non lu
        </button>
        {!t.answer && !editing && <AddFiles id={t.id} count={t.attachments.length} run={run} pending={pending} />}
        {canEdit && !editing && (
          <button type="button" className="btn-link" onClick={() => setEditing(true)}>Modifier la question</button>
        )}
        {canEdit && (
          <button
            type="button"
            className="btn-link tk-delete"
            disabled={pending}
            onClick={() => confirm("Supprimer cette question, sa réponse et ses pièces jointes ?") && run(() => deleteTicket(t.id), onDeleted)}
          >
            Supprimer
          </button>
        )}
      </div>
    </div>
  );
}

/** Ajouter une pièce jointe à une question en attente (sans passer par la réponse). */
function AddFiles({ id, count, run, pending }: { id: string; count: number; run: (fn: () => Promise<TicketResult>) => void; pending: boolean }) {
  return (
    <label className={pending || count >= FILES.maxCount ? "btn-link tk-add-file tk-add-file-off" : "btn-link tk-add-file"}>
      Ajouter une pièce jointe
      <input
        type="file"
        multiple
        hidden
        disabled={pending || count >= FILES.maxCount}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (files.length) run(() => addAttachments(id, formDataOf({}, files)));
        }}
      />
    </label>
  );
}

function EditQuestion({
  t,
  team,
  operations,
  me,
  pending,
  onCancel,
  onSave,
}: {
  t: TicketItem;
  team: Person[];
  operations: Op[];
  me: string;
  pending: boolean;
  onCancel: () => void;
  onSave: (input: { question: string; priority: number; operation: string; assignees: string[] }) => void;
}) {
  const [question, setQuestion] = useState(t.question);
  const [priority, setPriority] = useState<number>(t.priority);
  const [operation, setOperation] = useState(t.operationId ?? "");
  // Une personne qui n'a plus accès reste affichée tant qu'on ne la retire pas.
  const people = [...team, ...t.assignees.filter((e) => !team.some((p) => p.email === e)).map((email) => ({ email, name: email }))];
  const [assignees, setAssignees] = useState(t.assignees);

  return (
    <div className="tk-form tk-edit">
      <label className="tk-field">
        <span>Question</span>
        <textarea value={question} onChange={(e) => setQuestion(e.target.value)} rows={4} maxLength={QUESTION_MAX} />
      </label>
      <div className="tk-field">
        <span>Pour qui</span>
        <PeoplePicker team={people} value={assignees} onChange={setAssignees} me={me} />
      </div>
      <div className="tk-field">
        <span>Priorité</span>
        <PriorityPicker value={priority} onChange={setPriority} name={`tk-edit-${t.id}`} />
      </div>
      <label className="tk-field filter">
        <span>Opération</span>
        <select value={operation} onChange={(e) => setOperation(e.target.value)}>
          <option value="">Général (hors opération)</option>
          {t.operationId && !operations.some((o) => o.id === t.operationId) && <option value={t.operationId}>{t.operationName ?? "Opération"}</option>}
          {operations.map((o) => (
            <option key={o.id} value={o.id}>{o.name}</option>
          ))}
        </select>
      </label>
      <div className="tk-form-actions">
        <button type="button" className="btn-primary btn-small" disabled={pending} onClick={() => onSave({ question, priority, operation, assignees })}>
          Enregistrer →
        </button>
        <button type="button" className="btn-link" onClick={onCancel}>Annuler</button>
      </div>
    </div>
  );
}
