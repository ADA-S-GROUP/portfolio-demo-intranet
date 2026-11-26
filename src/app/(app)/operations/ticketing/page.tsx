import { requireView } from "@/lib/auth/views";
import { OperationsTabs } from "@/components/operations/OperationsTabs";
import { TicketBoard } from "@/components/ticketing/TicketBoard";
import type { SearchParams } from "@/lib/filters";
import { getOperationOptions } from "@/lib/queries/levees";
import { countUnreadForMe, getPeopleNames, getTeam, getTickets } from "@/lib/queries/tickets";
import { displayName, isView } from "@/lib/tickets";

export const metadata = { title: "Ticketing — Portail Démo" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Opérations › Ticketing : les questions internes, reprise du système Notion (une pile par personne, priorité, réponse capitalisée). */
export default async function TicketingPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { user } = await requireView("/operations/ticketing");
  const sp = await searchParams;
  const me = user.email.toLowerCase();
  const [tickets, team, names, operations, unread] = await Promise.all([
    getTickets(user.id),
    getTeam(),
    getPeopleNames(),
    getOperationOptions(),
    countUnreadForMe(user.id, me),
  ]);
  const view = one(sp.vue);
  const open = one(sp.t);

  return (
    <section>
      <span className="eyebrow">Opérations</span>
      <h1>Les questions de l&apos;équipe.</h1>
      <p className="subtitle">
        Posez-la ici plutôt que dans Slack : elle ne se perd pas, elle porte sa priorité, et sa réponse reste pour la suite.
      </p>
      <OperationsTabs current="/operations/ticketing" unread={unread} />
      <TicketBoard
        tickets={tickets}
        me={me}
        meName={names[me] ?? displayName(me, user.name)}
        isAdmin={user.role === "admin"}
        team={team}
        names={names}
        operations={operations.map((o) => ({ id: o.id, name: o.name }))}
        now={new Date().toISOString()}
        initialView={isView(view) ? view : null}
        initialOpen={ID.test(open) && tickets.some((t) => t.id === open) ? open : null}
      />
    </section>
  );
}
