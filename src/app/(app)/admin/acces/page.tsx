import { requireAdmin } from "@/lib/auth/session";
import { getViewRules } from "@/lib/auth/views";
import { AdminTabs } from "@/components/admin/AdminTabs";
import { ACCESS_LEVELS, VIEWS, VIEW_EDIT, VIEW_SCOPES, defaultRule } from "@/lib/views";
import { saveViewAccess } from "./actions";

export const metadata = { title: "Accès aux vues — Portail Démo" };

/**
 * Administration › Accès aux vues : qui voit chaque onglet (rôle minimum) et, pour les vues qui en ont une, la
 * restriction propre à la vue. Le menu, l'accueil et les onglets suivent ; la page elle-même refuse l'accès.
 */
export default async function AccesPage() {
  const me = await requireAdmin();
  const rules = await getViewRules();
  const sections = [...new Set(VIEWS.map((v) => v.section))];
  const levelLabel = (r: string) => ACCESS_LEVELS.find((l) => l.value === r)?.label ?? r;

  return (
    <section>
      <span className="eyebrow">Administration</span>
      <h1>Accès aux vues.</h1>
      <p className="subtitle">
        Qui voit chaque onglet de l&apos;intranet. Une vue fermée disparaît du menu et des onglets, et son adresse renvoie
        à l&apos;accueil. L&apos;Administration reste réservée aux admins.
      </p>
      <AdminTabs current="/admin/acces" />

      <form action={saveViewAccess}>
        <div className="table-scroll">
          <table className="table va-table">
            <thead>
              <tr><th>Vue</th><th>Visible par</th><th>Restriction propre à la vue</th></tr>
            </thead>
            {sections.map((s) => (
              <tbody key={s}>
                <tr className="va-section"><th colSpan={3}>{s}</th></tr>
                {VIEWS.filter((v) => v.section === s).map((v) => {
                  const rule = rules.get(v.href) ?? defaultRule(v.href);
                  const scope = VIEW_SCOPES[v.href];
                  const edit = VIEW_EDIT[v.href];
                  const changed = rules.has(v.href);
                  return (
                    <tr key={v.href}>
                      <td>
                        {v.label}
                        <span className="te-count">{v.href}</span>
                      </td>
                      <td>
                        {rule.minRole === "founder" && !me.founder ? (
                          <span title="Seul un founder modifie cette règle">{levelLabel("founder")}</span>
                        ) : (
                          <select name={`min:${v.href}`} defaultValue={rule.minRole} className="va-select" aria-label={`${v.label} : visible par`}>
                            {ACCESS_LEVELS.filter((l) => me.founder || l.value !== "founder").map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
                          </select>
                        )}
                        {changed && rule.minRole !== v.defaultMinRole && <span className="te-count">défaut : {levelLabel(v.defaultMinRole).toLowerCase()}</span>}
                      </td>
                      <td>
                        {scope ? (
                          <label className="va-scope">
                            <input type="checkbox" name={`scoped:${v.href}`} value="1" defaultChecked={rule.scoped} />
                            <span>
                              {scope.label}
                              <span className="va-scope-detail">{scope.detail}</span>
                            </span>
                          </label>
                        ) : edit ? null : (
                          <span className="cm-muted">—</span>
                        )}
                        {edit && (
                          <label className="va-scope">
                            <span>
                              Peut modifier :{" "}
                              {rule.editMinRole === "founder" && !me.founder ? (
                                levelLabel("founder").toLowerCase()
                              ) : (
                                <select name={`edit:${v.href}`} defaultValue={rule.editMinRole ?? edit.defaultMinRole} className="va-select" aria-label={`${v.label} : modifiable par`}>
                                  {ACCESS_LEVELS.filter((l) => me.founder || l.value !== "founder").map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
                                </select>
                              )}
                              <span className="va-scope-detail">{edit.label} Il faut aussi voir la vue.</span>
                            </span>
                          </label>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            ))}
          </table>
        </div>
        <p className="va-actions"><button type="submit" className="btn-primary">Enregistrer →</button></p>
      </form>

      <p className="footnote">
        Membres = adresses @demo.example ; invités = adresses extérieures autorisées dans l&apos;onglet Invités ; les
        admins voient tout, sauf les vues « Founders seulement » (réglables par les founders seulement). Une restriction propre à une vue est une logique développée pour cette vue seulement (elle ne
        s&apos;applique pas aux admins) : les autres vues n&apos;en ont pas tant qu&apos;on ne l&apos;a pas construite. Le
        changement s&apos;applique à la prochaine page chargée.
      </p>
    </section>
  );
}
