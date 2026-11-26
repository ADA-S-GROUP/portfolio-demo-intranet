import { requireAdmin } from "@/lib/auth/session";
import { AdminTabs } from "@/components/admin/AdminTabs";
import { OptionListEditor } from "@/components/admin/OptionListEditor";
import { OPTION_LISTS, OPTION_LIST_KEYS } from "@/lib/optionLists";
import { getOptionLists } from "@/lib/queries/options";

export const metadata = { title: "Listes d'options — Portail Démo" };

/** Administration : valeurs des listes déroulantes de l'intranet (même vue que la fenêtre « Modifier les options… »). */
export default async function ListesPage() {
  await requireAdmin();
  const lists = await getOptionLists();
  return (
    <section>
      <span className="eyebrow">Administration</span>
      <h1>Listes d&apos;options.</h1>
      <p className="subtitle">
        Les choix proposés dans les listes déroulantes de l&apos;intranet. Vous pouvez aussi les modifier sur place : dernière
        ligne de chaque liste déroulante, « Modifier les options… ».
      </p>
      <AdminTabs current="/admin/listes" />
      {OPTION_LIST_KEYS.map((k) => (
        <section key={k} className="te-phase">
          <h3 className="te-phase-title">
            {OPTION_LISTS[k].label}
            <span className="te-count">{OPTION_LISTS[k].where}</span>
          </h3>
          <OptionListEditor list={k} items={lists[k]} />
        </section>
      ))}
      <p className="footnote">
        Renommer une option la renomme partout où elle est utilisée. Une option retirée des responsables ou des outils est
        aussi retirée des tâches ; un type de document encore utilisé par un lien ne peut pas être retiré (renommez-le, ou
        changez d&apos;abord le type de ces liens).
      </p>
    </section>
  );
}
