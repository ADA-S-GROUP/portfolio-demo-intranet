import Link from "next/link";
import { requireView } from "@/lib/auth/views";
import { RessourcesTabs } from "@/components/ressources/RessourcesTabs";
import { SubmitSelect } from "@/components/admin/SubmitSelect";
import { AUDIENCES, KIT_DOCS, SALES_KITS, docHref, getKitAudiences, getKitScenario, isNewKit, visibleDocs } from "@/lib/vente";
import { todayParis } from "@/lib/queries/levees";
import { setDocAudience, setKitScenario } from "./actions";

export const metadata = { title: "Ressources de vente — Portail Démo" };

const fmtDate = (d: string) => new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(d));

/**
 * Ressources : un kit de vente par opération (fiche de pitch, version founders, simulateur, PDF), pour les
 * experts. Chaque document est visible par tous ou par les founders seulement : réglage réservé aux founders.
 */
export default async function VentePage() {
  const { user } = await requireView("/ressources/vente");
  const today = todayParis();
  const kits = (
    await Promise.all(
      SALES_KITS.map(async (k) => {
        const [audiences, visible, scenario] = await Promise.all([getKitAudiences(k), visibleDocs(k, user), getKitScenario(k)]);
        return { k, audiences, scenario, docs: KIT_DOCS.filter((d) => visible.includes(d.key)) };
      }),
    )
  ).filter((x) => x.docs.length > 0);

  return (
    <section>
      <span className="eyebrow">Ressources</span>
      <h1>Ressources de vente.</h1>
      <p className="subtitle">Tout ce qu&apos;il faut pour présenter une opération : le pitch, les chiffres, les réponses aux questions difficiles et le simulateur.</p>
      <RessourcesTabs current="/ressources/vente" />
      {kits.length === 0 ? (
        <div className="card-empty">Aucune ressource de vente pour l&apos;instant.</div>
      ) : (
        <div className="vente-kits">
          {kits.map(({ k, audiences, scenario, docs }) => (
            <article key={k.slug} className="vente-kit">
              <div className="vente-kit-head">
                <span className="vente-kit-op">Opération {k.operation}</span>
                {isNewKit(k, today) && <span className="vente-new">Nouveau · lancée le {fmtDate(k.launchedOn)}</span>}
              </div>
              <h2>
                <Link href={docHref(k, docs.find((d) => d.path !== null)?.key ?? docs[0].key)}>{k.company}</Link>
              </h2>
              <p className="vente-kit-summary">{k.summary}</p>
              <ul className="vente-kit-facts">
                {k.highlights.map((h) => (
                  <li key={h}>{h}</li>
                ))}
              </ul>
              <div className="vente-kit-actions">
                {docs.map((d, i) =>
                  d.path === null ? (
                    <a key={d.key} className="btn-link" href={docHref(k, d.key)} target="_blank" rel="noopener">{d.label} ↗</a>
                  ) : (
                    <Link key={d.key} className={i === 0 ? "btn-primary" : "btn-secondary"} href={docHref(k, d.key)}>
                      {d.label} →
                    </Link>
                  ),
                )}
              </div>
              {user.founder && (
                <div className="vente-access">
                  {k.scenarios && scenario && (
                    <div className="vente-scenario">
                      <span>
                        {k.scenarios.label} affichée aux conseillers
                        {scenario !== k.scenarios.pdf && <span className="te-count">PDF experts masqué : rédigé sur {k.scenarios.pdf} actions</span>}
                      </span>
                      <form action={setKitScenario}>
                        <input type="hidden" name="kit" value={k.slug} />
                        <SubmitSelect name="scenario" defaultValue={scenario} className="va-select vente-founders-only" aria-label={`${k.company} : ${k.scenarios.label}`}>
                          {k.scenarios.options.map((o) => (
                            <option key={o.value} value={o.value}>{o.label}</option>
                          ))}
                        </SubmitSelect>
                      </form>
                    </div>
                  )}
                  <p className="vente-access-title">Qui voit quoi <span className="te-count">réglage réservé aux founders</span></p>
                  <ul>
                    {KIT_DOCS.map((d) => (
                      <li key={d.key}>
                        <span>{d.label}</span>
                        <form action={setDocAudience}>
                          <input type="hidden" name="kit" value={k.slug} />
                          <input type="hidden" name="doc" value={d.key} />
                          <SubmitSelect name="audience" defaultValue={audiences[d.key]} className={audiences[d.key] === "founders" ? "va-select vente-founders-only" : "va-select"} aria-label={`${d.label} : visible par`}>
                            {AUDIENCES.map((a) => (
                              <option key={a.value} value={a.value}>{a.label}</option>
                            ))}
                          </SubmitSelect>
                        </form>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <p className="vente-kit-version">{k.version} · document interne et nominatif, ne pas transmettre aux membres ni capturer.</p>
            </article>
          ))}
        </div>
      )}
      <p className="footnote">
        Les passages en rouge sont confidentiels : donnez-en le sens, jamais les chiffres. Chaque page affiche le nom de la personne qui la consulte.
        Une question qui n&apos;y est pas : posez-la dans <Link href="/operations/ticketing">Opérations › Ticketing</Link>.
      </p>
    </section>
  );
}
