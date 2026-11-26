import Link from "next/link";
import { requireAdmin } from "@/lib/auth/session";
import { AdminTabs } from "@/components/admin/AdminTabs";
import { TaskEditor } from "@/components/admin/TaskEditor";
import { getStandardTasks } from "@/lib/queries/levees";
import { getOptionLists } from "@/lib/queries/options";

export const metadata = { title: "Tâches des opérations — Portail Démo" };

/** Administration : standard des tâches d'une levée (même liste pour toutes les opérations). */
export default async function TachesPage() {
  await requireAdmin();
  const [tasks, options] = await Promise.all([getStandardTasks(), getOptionLists()]);
  return (
    <section>
      <span className="eyebrow">Administration</span>
      <h1>Tâches des opérations.</h1>
      <p className="subtitle">
        Le standard d&apos;une levée, identique pour toutes les opérations : nom de la tâche, phase, responsable, outil, et
        si elle vaut pour les offres privées, publiques ou les deux.
      </p>
      <AdminTabs current="/admin/taches" />
      <TaskEditor tasks={tasks} options={{ task_who: options.task_who, task_tool: options.task_tool }} />
      <p className="footnote">
        Les listes Responsable et Outil se modifient avec « Modifier les options… » en bas de chaque liste, ou dans{" "}
        <Link href="/admin/listes" className="btn-link">Listes d&apos;options</Link>. Chaque modification s&apos;applique tout de suite à toutes les opérations. Supprimer une tâche efface aussi ses coches ;
        renommer, déplacer ou changer le type d&apos;offre d&apos;une tâche les conserve.{" "}
        <Link href="/operations" className="btn-link">Voir le planning des opérations →</Link>
      </p>
    </section>
  );
}
