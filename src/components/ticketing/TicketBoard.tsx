"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { markAllRead, markRead } from "@/app/(app)/operations/ticketing/actions";
import { fold } from "@/lib/format";
import { PRIORITIES, VIEWS, displayName, freshness, type Person, type TicketItem, type TicketView } from "@/lib/tickets";
import { NewTicketDialog } from "./NewTicketDialog";
import { TicketDetail } from "./TicketDetail";
import { PriorityPill, ago, daysSince, fmtDay } from "./parts";

type Op = { id: string; name: string };
type Status = "all" | "waiting" | "answered";
const GENERAL = "general";

const FRESH_LABEL = { new: "Nouveau", answer: "Nouvelle réponse", updated: "Modifié" } as const;

/**
 * Filtres utiles dans chaque vue. Ma pile = sans réponse et pour moi : ni statut ni « pour qui », mais « posée par ».
 * Mes questions = posées par moi : pas de « posée par ». Un filtre masqué est remis à zéro en changeant de vue.
 */
type FilterKey = "status" | "priority" | "asker" | "who" | "op";
const VIEW_FILTERS: Record<TicketView, FilterKey[]> = {
  pour_moi: ["priority", "asker", "op"],
  mes: ["status", "priority", "who", "op"],
  toutes: ["status", "priority", "asker", "who", "op"],
};

/**
 * Le ticketing : deux CTA (interroger la base, bientôt ; nouvelle question), un switch (ma pile, mes questions, toutes),
 * une recherche et des filtres, puis la liste. Un ticket non lu (ou changé depuis ma lecture) est mis en avant ; l'ouvrir
 * le marque comme lu.
 */
export function TicketBoard({
  tickets,
  me,
  meName,
  isAdmin,
  team,
  names,
  operations,
  now,
  initialView,
  initialOpen,
}: {
  tickets: TicketItem[];
  me: string;
  meName: string;
  isAdmin: boolean;
  team: Person[];
  names: Record<string, string>;
  operations: Op[];
  now: string;
  initialView: TicketView | null;
  initialOpen: string | null;
}) {
  const router = useRouter();
  const [, start] = useTransition();
  const pile = tickets.filter((t) => !t.answer && t.assignees.includes(me));
  const mine = tickets.filter((t) => t.askedBy === me);
  const [view, setView] = useState<TicketView>(initialView ?? (pile.length ? "pour_moi" : mine.length ? "mes" : "toutes"));
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<Status>("all");
  const [priority, setPriority] = useState(0);
  const [who, setWho] = useState("");
  const [asker, setAsker] = useState("");
  const [op, setOp] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [openId, setOpenId] = useState<string | null>(initialOpen);
  const [reads, setReads] = useState<Record<string, string | null>>({});
  const [dialog, setDialog] = useState(false);
  const [prefill, setPrefill] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  const nameOf = (email: string) => names[email] ?? team.find((p) => p.email === email)?.name ?? displayName(email);
  // Lecture locale (ouverture, « non lu ») en attendant le serveur ; la plus récente des deux l'emporte.
  const readAtOf = (t: TicketItem) => {
    if (!(t.id in reads)) return t.readAt;
    const local = reads[t.id];
    if (local === null) return null;
    return t.readAt && t.readAt > local ? t.readAt : local;
  };
  const freshOf = (t: TicketItem) => freshness({ ...t, readAt: readAtOf(t) });

  // L'adresse garde la vue et le ticket ouvert : un lien copié rouvre le même ticket.
  useEffect(() => {
    const u = new URL(window.location.href);
    u.searchParams.set("vue", view);
    if (openId) u.searchParams.set("t", openId);
    else u.searchParams.delete("t");
    window.history.replaceState(null, "", u);
  }, [view, openId]);

  // Ouvrir un ticket non lu le marque comme lu (ici tout de suite, en base sans attendre).
  const open = (id: string | null) => {
    setOpenId(id);
    const t = id ? tickets.find((x) => x.id === id) : null;
    if (t && freshOf(t) !== "read") {
      setReads((r) => ({ ...r, [t.id]: new Date().toISOString() }));
      start(async () => {
        await markRead(t.id);
      });
    }
  };
  useEffect(() => {
    if (!initialOpen) return;
    open(initialOpen);
    document.getElementById(`tk-${initialOpen}`)?.scrollIntoView({ block: "center" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const base = view === "pour_moi" ? pile : view === "mes" ? mine : tickets;
  const tokens = fold(q).split(/\s+/).filter(Boolean);
  const shown = (() => {
    const list = base.filter((t) => {
      if (status === "waiting" && t.answer) return false;
      if (status === "answered" && !t.answer) return false;
      if (priority && t.priority !== priority) return false;
      if (who && !t.assignees.includes(who)) return false;
      if (asker && t.askedBy !== asker) return false;
      if (op === GENERAL ? t.operationId !== null : op && t.operationId !== op) return false;
      if (unreadOnly && freshOf(t) === "read") return false;
      if (tokens.length) {
        const hay = fold(
          [
            t.question,
            t.answer ?? "",
            t.operationName ?? "Général hors opération",
            nameOf(t.askedBy),
            ...t.assignees.map(nameOf),
            ...t.attachments.map((a) => a.filename),
            `P${t.priority}`,
          ].join(" "),
        );
        if (!tokens.every((w) => hay.includes(w))) return false;
      }
      return true;
    });
    // Ma pile : P1 d'abord, la plus ancienne en premier. Ailleurs (comme dans Notion) : les réponses d'abord, les plus
    // récentes en tête, puis celles qui attendent.
    if (view === "pour_moi") return list.sort((a, b) => a.priority - b.priority || a.createdAt.localeCompare(b.createdAt));
    return list.sort(
      (a, b) =>
        Number(!!b.answer) - Number(!!a.answer) ||
        (b.answeredAt ?? "").localeCompare(a.answeredAt ?? "") ||
        b.createdAt.localeCompare(a.createdAt),
    );
  })();

  const unread = (list: TicketItem[]) => list.filter((t) => freshOf(t) !== "read").length;
  const counts: Record<TicketView, { n: number; unread: number }> = {
    pour_moi: { n: pile.length, unread: unread(pile) },
    mes: { n: mine.length, unread: unread(mine) },
    toutes: { n: tickets.length, unread: unread(tickets) },
  };
  const filtered = status !== "all" || priority > 0 || !!who || !!asker || !!op || unreadOnly;
  const clearFilters = () => {
    setStatus("all");
    setPriority(0);
    setWho("");
    setAsker("");
    setOp("");
    setUnreadOnly(false);
  };
  const shows = (k: FilterKey) => VIEW_FILTERS[view].includes(k);
  // Changer de vue remet à zéro les filtres qu'elle n'affiche pas : rien ne filtre en douce.
  const switchView = (v: TicketView) => {
    setView(v);
    const keep = VIEW_FILTERS[v];
    if (!keep.includes("status")) setStatus("all");
    if (!keep.includes("who")) setWho("");
    if (!keep.includes("asker")) setAsker("");
  };
  const shownUnread = shown.filter((t) => freshOf(t) !== "read");
  const byName = (a: string, b: string) => nameOf(a).localeCompare(nameOf(b), "fr");
  const whoOptions = [...new Set([...team.map((p) => p.email), ...tickets.flatMap((t) => t.assignees)])].sort(byName);
  // « Posée par » : les personnes qui ont posé des questions dans la vue (pas soi-même dans sa pile).
  const askerOptions = [...new Set(base.map((t) => t.askedBy))].sort(byName);

  return (
    <div className="tk">
      <div className="tk-ctas">
        <button type="button" className="btn-primary tk-cta" disabled title="Bientôt : décrivez votre question, l'IA cherche la réponse déjà donnée dans la base.">
          Interroger la base →<span className="tk-soon">Bientôt</span>
        </button>
        <button
          type="button"
          className="btn-outline tk-cta"
          onClick={() => {
            setPrefill("");
            setDialog(true);
          }}
        >
          Nouvelle question +
        </button>
      </div>

      <div className="tk-toolbar">
        <div className="switch" role="tablist" aria-label="Questions affichées">
          {(Object.keys(VIEWS) as TicketView[]).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              className={view === v ? "switch-opt switch-on" : "switch-opt"}
              onClick={() => switchView(v)}
            >
              {VIEWS[v]}
              <span className="tk-count">{counts[v].n}</span>
              {counts[v].unread > 0 && <span className="tk-dot" title={`${counts[v].unread} non lue${counts[v].unread > 1 ? "s" : ""}`} />}
            </button>
          ))}
        </div>
        <input
          className="tk-search"
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Chercher une question, une réponse, une opération, une personne…"
          aria-label="Chercher dans les questions"
        />
      </div>

      <div className="tk-filters">
        {shows("status") && (
          <label className="tk-filter">
            Statut
            <select value={status} onChange={(e) => setStatus(e.target.value as Status)}>
              <option value="all">Toutes</option>
              <option value="waiting">En attente</option>
              <option value="answered">Répondues</option>
            </select>
          </label>
        )}
        <label className="tk-filter">
          Priorité
          <select value={priority} onChange={(e) => setPriority(Number(e.target.value))}>
            <option value={0}>Toutes</option>
            {PRIORITIES.map((p) => (
              <option key={p.value} value={p.value}>{p.short} — {p.label}</option>
            ))}
          </select>
        </label>
        {shows("asker") && (
          <label className="tk-filter">
            Posée par
            <select value={asker} onChange={(e) => setAsker(e.target.value)}>
              <option value="">Tout le monde</option>
              {askerOptions.map((e) => (
                <option key={e} value={e}>{nameOf(e)}{e === me ? " (vous)" : ""}</option>
              ))}
            </select>
          </label>
        )}
        {shows("who") && (
          <label className="tk-filter">
            Pour qui
            <select value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">Tout le monde</option>
              {whoOptions.map((e) => (
                <option key={e} value={e}>{nameOf(e)}{e === me ? " (vous)" : ""}</option>
              ))}
            </select>
          </label>
        )}
        <label className="tk-filter">
          Opération
          <select value={op} onChange={(e) => setOp(e.target.value)}>
            <option value="">Toutes</option>
            <option value={GENERAL}>Général (hors opération)</option>
            {operations.map((o) => (
              <option key={o.id} value={o.id}>{o.name}</option>
            ))}
          </select>
        </label>
        <label className="tk-filter tk-filter-check">
          <input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} />
          Non lues seulement
        </label>
        {filtered && <button type="button" className="btn-link" onClick={clearFilters}>Effacer les filtres</button>}
        {shownUnread.length > 0 && (
          <button
            type="button"
            className="btn-link tk-readall"
            onClick={() => {
              const at = new Date().toISOString();
              setReads((r) => ({ ...r, ...Object.fromEntries(shownUnread.map((t) => [t.id, at])) }));
              start(async () => {
                await markAllRead(shownUnread.map((t) => t.id));
                router.refresh();
              });
            }}
          >
            Tout marquer comme lu ({shownUnread.length})
          </button>
        )}
      </div>

      {notice && (
        <p className="msg msg-info tk-notice" role="status">
          {notice}
        </p>
      )}
      {shown.length === 0 ? (
        <div className="card-empty tk-empty">
          {tokens.length ? (
            <>
              Aucune question ne correspond à « {q.trim()} ».{" "}
              <button
                type="button"
                className="btn-link"
                onClick={() => {
                  setPrefill(q.trim());
                  setDialog(true);
                }}
              >
                La poser à l&apos;équipe →
              </button>
            </>
          ) : view === "pour_moi" && !filtered ? (
            "Rien dans votre pile : aucune question en attente ne vous est adressée."
          ) : view === "mes" && !filtered ? (
            "Vous n'avez pas encore posé de question."
          ) : tickets.length === 0 ? (
            "Aucune question pour l'instant : posez la première."
          ) : (
            "Aucune question ne correspond à ces filtres."
          )}
        </div>
      ) : (
        <ul className="tk-list">
          {shown.map((t) => {
            const fresh = freshOf(t);
            const isOpen = openId === t.id;
            const waitDays = daysSince(t.createdAt, now);
            const cls = ["tk-item", fresh !== "read" && "tk-item-new", isOpen && "tk-item-open"].filter(Boolean).join(" ");
            return (
              <li key={t.id} id={`tk-${t.id}`} className={cls}>
                <button type="button" className="tk-head" aria-expanded={isOpen} onClick={() => open(isOpen ? null : t.id)}>
                  <PriorityPill value={t.priority} />
                  <span className="tk-main">
                    <span className="tk-q">{t.question}</span>
                    <span className="tk-meta">
                      <span>{t.operationName ?? "Général"}</span>
                      <span>
                        {t.askedBy === me ? "vous" : nameOf(t.askedBy)} → {t.assignees.map((e) => (e === me ? "vous" : nameOf(e))).join(", ")}
                      </span>
                      <span>{fmtDay(t.createdAt)}</span>
                      {t.attachments.length > 0 && <span>📎 {t.attachments.length}</span>}
                    </span>
                  </span>
                  <span className="tk-side">
                    {fresh !== "read" && <span className="tk-new">{FRESH_LABEL[fresh]}</span>}
                    {t.answer ? (
                      <span className="tk-state-done">Répondue{t.answeredBy ? ` par ${t.answeredBy === me ? "vous" : nameOf(t.answeredBy)}` : ""} ✓</span>
                    ) : (
                      <span className={t.priority === 1 && waitDays >= 1 ? "tk-state-wait tk-state-late" : "tk-state-wait"}>
                        En attente · {ago(t.createdAt, now)}
                      </span>
                    )}
                    {t.publicAnswer && <span className="tk-public tk-public-on">Publiable</span>}
                  </span>
                </button>
                {isOpen && (
                  <TicketDetail
                    key={`${t.id}-${t.activityAt}`}
                    t={t}
                    me={me}
                    isAdmin={isAdmin}
                    team={team}
                    nameOf={nameOf}
                    operations={operations}
                    onUnread={() => {
                      setReads((r) => ({ ...r, [t.id]: null }));
                      setOpenId(null);
                    }}
                    onDeleted={() => {
                      setOpenId(null);
                      setNotice("Question supprimée.");
                    }}
                    onAnswered={(answered) => {
                      if (!answered) return setNotice("Réponse retirée : la question est de nouveau en attente.");
                      setNotice(
                        view === "pour_moi"
                          ? "Réponse envoyée : la question sort de votre pile et remonte chez la personne qui l'a posée."
                          : "Réponse enregistrée : elle remonte chez la personne qui a posé la question.",
                      );
                      if (view === "pour_moi") setOpenId(null);
                    }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="section-note">
        {shown.length} question{shown.length > 1 ? "s" : ""} affichée{shown.length > 1 ? "s" : ""}
        {view === "pour_moi" ? " : votre pile, P1 d'abord, la plus ancienne en premier." : " : celles qui ont une réponse d'abord, une réponse donnée à quelqu'un d'autre peut vous servir."}
      </p>

      <details className="tk-help">
        <summary>Comment ça marche</summary>
        <ul>
          <li>
            <strong>À traiter pour moi</strong> : les questions qu&apos;on vous pose, sans réponse, P1 en premier. Répondez : la
            question sort de votre pile et remonte chez la personne qui l&apos;a posée. On déroule la pile à 9 h et à 14 h.
          </li>
          <li>
            <strong>Mes questions</strong> : celles que vous avez posées, les réponses en premier. <strong>Toutes les questions</strong> :
            celles de toute l&apos;équipe.
          </li>
          <li>
            <strong>Nouveau</strong> : une question que vous n&apos;avez pas encore ouverte, ou une réponse arrivée depuis.
            L&apos;ouvrir la marque comme lue.
          </li>
          <li>
            <strong>Priorité</strong>, sur la conséquence et pas sur le ressenti :
            <ul>
              {PRIORITIES.map((p) => (
                <li key={p.value}>
                  <strong>{p.short} — {p.label}</strong> : {p.help}
                </li>
              ))}
            </ul>
          </li>
          <li>
            <strong>Pas de statut</strong> : sans réponse = en attente, avec réponse = traitée. <strong>Publiable en externe</strong>,
            côté répondant : la réponse peut être reprise telle quelle devant un investisseur (décochée par défaut).
          </li>
          <li>
            Ce qui ne va pas ici : une tâche liée à un investisseur (tâches Attio), une urgence à la minute (Slack), un échange
            qui demande trois allers-retours (un call de 10 min).
          </li>
        </ul>
      </details>

      <NewTicketDialog
        open={dialog}
        onClose={() => setDialog(false)}
        onCreated={(id) => {
          setDialog(false);
          switchView("mes");
          setQ("");
          clearFilters();
          setOpenId(id);
          setReads((r) => ({ ...r, [id]: new Date().toISOString() }));
          router.refresh();
        }}
        onOpenTicket={(id) => {
          setDialog(false);
          switchView("toutes");
          setQ("");
          clearFilters();
          open(id);
          setTimeout(() => document.getElementById(`tk-${id}`)?.scrollIntoView({ block: "center" }), 50);
        }}
        prefill={prefill}
        team={team}
        operations={operations}
        tickets={tickets}
        me={me}
        meName={meName}
      />
    </div>
  );
}
