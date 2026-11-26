import { requireView } from "@/lib/auth/views";
import { ActionJournal } from "@/components/journal/ActionJournal";
import { OperationsTabs } from "@/components/operations/OperationsTabs";
import { ERRORS_BEFORE_DAYS } from "@/lib/actionLog";
import { todayParisDate } from "@/lib/filters";
import { getActionImpacts, getActions, getFirstLeadDay } from "@/lib/queries/actionLog";
import { getErrorActionImpacts } from "@/lib/queries/errors";
import { countUnreadForMe } from "@/lib/queries/tickets";

export const metadata = { title: "Journal des actions — Portail Démo" };

/**
 * Opérations › Journal des actions : les décisions prises après lecture des tableaux de bord (saisies avec le crayon),
 * et l'effet de chacune, mesuré selon son type (taux des cohortes, volume d'erreurs), recalculé à chaque lecture.
 */
export default async function JournalPage() {
  const { user } = await requireView("/operations/journal");
  const today = todayParisDate();
  const actions = await getActions();
  const [impacts, errorImpacts, unread, firstDay] = await Promise.all([
    getActionImpacts(actions, today),
    getErrorActionImpacts(actions, today),
    countUnreadForMe(user.id, user.email.toLowerCase()),
    getFirstLeadDay(),
  ]);

  return (
    <section>
      <span className="eyebrow">Opérations</span>
      <h1>Le journal des actions.</h1>
      <p className="subtitle">Ce qu&apos;on a décidé pour améliorer un KPI ou faire tomber des erreurs, et ce que ça a donné.</p>
      <OperationsTabs current="/operations/journal" unread={unread} />
      <p className="section-text view-intro">
        Chaque type d&apos;action a sa mesure. <strong>Cohortes &amp; KPI</strong> : une cohorte progresse toujours un peu
        toute seule, l&apos;impact se lit donc face à la <strong>normale</strong>, ce qu&apos;ont fait les cohortes précédentes
        au même âge. <strong>Stack &amp; erreurs</strong> : le volume d&apos;erreurs par jour depuis l&apos;action, face aux{" "}
        {ERRORS_BEFORE_DAYS} jours d&apos;avant. Tout est recalculé à chaque lecture.
      </p>
      <ActionJournal actions={actions} impacts={impacts} errorImpacts={errorImpacts} today={today} firstDay={firstDay} />
    </section>
  );
}
