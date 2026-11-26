import { requireView } from "@/lib/auth/views";
import { RessourcesTabs } from "@/components/ressources/RessourcesTabs";
import { LinksTable, type LinkGroup } from "@/components/ressources/LinksTable";
import { getOperationOptions } from "@/lib/queries/levees";
import { getLinks } from "@/lib/queries/links";
import { getOptionLists } from "@/lib/queries/options";

export const metadata = { title: "Liens — Portail Démo" };

const ORPHAN_NOTE = "Opération d'origine";

/** Ressources : liens des documents partagés aux investisseurs (deck, DIS, statuts, contrat…), un groupe par opération. */
export default async function LiensPage() {
  const { user } = await requireView("/ressources/liens");
  const [links, operations, lists] = await Promise.all([getLinks(), getOperationOptions(), getOptionLists()]);

  // Ordre des groupes : la maison, puis les opérations (ouvertes d'abord), puis les liens dont l'opération est introuvable.
  const known = new Set(operations.map((o) => o.id));
  const isOrphan = (l: (typeof links)[number]) => (l.operationId !== null && !known.has(l.operationId)) || (l.operationId === null && !!l.note?.startsWith(ORPHAN_NOTE));
  const groups: LinkGroup[] = [];
  const general = links.filter((l) => l.operationId === null && !isOrphan(l));
  if (general.length) groups.push({ key: "general", name: "Société Exemple", links: general });
  for (const o of operations) {
    const ls = links.filter((l) => l.operationId === o.id);
    if (ls.length) groups.push({ key: o.id, name: o.name, links: ls });
  }
  const orphans = links.filter(isOrphan);
  if (orphans.length) groups.push({ key: "orphans", name: "Opération à rattacher", links: orphans });

  return (
    <section>
      <span className="eyebrow">Ressources</span>
      <h1>Liens des documents.</h1>
      <p className="subtitle">Le deck, le DIS, les statuts, le contrat : copiez le lien en un clic, ou ajoutez-en un en bas de page.</p>
      <RessourcesTabs current="/ressources/liens" />
      <LinksTable groups={groups} operations={operations.map((o) => ({ id: o.id, name: o.name }))} types={{ items: lists.link_type, isAdmin: user.role === "admin" }} />
      <p className="footnote">
        « Téléchargeable » indique si le lien autorise le destinataire à télécharger le document. Les PDF sensibles (attestations, RIB) restent dans le Drive de l&apos;opération.
      </p>
    </section>
  );
}
