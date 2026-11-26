import { desc, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/session";
import { isDomainMember, isEnvAdmin, isEnvFounder, isFounderFor, roleFor } from "@/lib/auth/access";
import { AdminTabs } from "@/components/admin/AdminTabs";
import { SubmitSelect } from "@/components/admin/SubmitSelect";
import { displayName } from "@/lib/tickets";
import { setRole, setDisplayName } from "./actions";

export const metadata = { title: "Utilisateurs — Portail Démo" };

const fmt = (d: Date | null, time = false) =>
  d
    ? d.toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", year: "numeric", ...(time ? { hour: "2-digit", minute: "2-digit" } : {}) })
    : "—";

/** Administration : toutes les adresses qui se sont connectées, leur dernière connexion, et le rôle admin. */
export default async function UtilisateursPage() {
  const me = await requireAdmin();
  const u = schema.users;
  const [users, guests] = await Promise.all([
    db.select().from(u).orderBy(sql`${u.lastLoginAt} DESC NULLS LAST`, desc(u.createdAt)),
    db.select().from(schema.guestAccess),
  ]);
  const now = new Date();
  const guestOk = new Map(guests.map((g) => [g.email, !g.revokedAt && (!g.expiresAt || g.expiresAt > now)]));
  const access = (email: string, disabled: boolean) =>
    disabled ? "Désactivé" : isDomainMember(email) ? "Équipe" : guestOk.get(email) ? "Invité" : "Accès retiré";
  const admins = users.filter((x) => roleFor(x.email, x.isAdmin, x.isFounder) === "admin").length;
  const founders = users.filter((x) => isFounderFor(x.email, x.isFounder)).length;

  return (
    <section>
      <span className="eyebrow">Administration</span>
      <h1>Utilisateurs.</h1>
      <p className="subtitle">
        Chaque adresse qui s&apos;est connectée à l&apos;intranet, avec sa dernière connexion et son rôle. Les admins voient
        l&apos;Administration et tout l&apos;intranet ; ce que voient les membres et les invités se règle dans Accès aux vues.
      </p>
      <AdminTabs current="/admin/utilisateurs" />

      <p className="te-count">{users.length} adresse{users.length > 1 ? "s" : ""} · {admins} admin{admins > 1 ? "s" : ""}, dont {founders} founder{founders > 1 ? "s" : ""}</p>
      {users.length === 0 ? (
        <div className="card-empty">Personne ne s&apos;est encore connecté.</div>
      ) : (
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr><th>Email</th><th>Nom affiché</th><th>Accès</th><th>Rôle</th><th>Dernière connexion</th><th>Première connexion</th></tr>
            </thead>
            <tbody>
              {users.map((x) => {
                const role = roleFor(x.email, x.isAdmin, x.isFounder);
                const founder = isFounderFor(x.email, x.isFounder);
                const level = founder ? "founder" : role;
                const label = founder ? "Founder" : role === "admin" ? "Admin" : "Membre";
                const self = x.id === me.id;
                // Un admin ne touche pas au rôle d'un founder ; seul un founder propose « Founder ».
                const locked = isEnvFounder(x.email) || ((founder || isEnvAdmin(x.email)) && !me.founder);
                return (
                  <tr key={x.id}>
                    <td>{x.email}{self && <span className="te-count">vous</span>}</td>
                    <td>
                      <form action={setDisplayName} className="us-name">
                        <input type="hidden" name="id" value={x.id} />
                        <input name="name" defaultValue={x.name ?? ""} placeholder={displayName(x.email)} aria-label={`Nom affiché de ${x.email}`} maxLength={60} />
                        <button type="submit" className="btn-link">OK</button>
                      </form>
                    </td>
                    <td>{access(x.email, x.disabled)}</td>
                    <td>
                      {role === "guest" ? (
                        "Invité"
                      ) : locked || self ? (
                        <span title={isEnvFounder(x.email) ? "Adresse listée dans la variable FOUNDER_EMAILS (Railway)" : isEnvAdmin(x.email) && !founder ? "Adresse listée dans la variable ADMIN_EMAILS (Railway)" : self ? "Vous ne pouvez pas modifier votre propre rôle" : "Seul un founder modifie le rôle d'un founder"}>
                          {role === "admin" ? <span className="pill">{label}</span> : label}
                          {(isEnvFounder(x.email) || (isEnvAdmin(x.email) && !founder)) && <span className="te-count">permanent</span>}
                        </span>
                      ) : (
                        <form action={setRole} className="us-role">
                          <input type="hidden" name="id" value={x.id} />
                          <SubmitSelect name="role" defaultValue={level} aria-label={`Rôle de ${x.email}`}>
                            {!isEnvAdmin(x.email) && <option value="member">Membre</option>}
                            <option value="admin">{isEnvAdmin(x.email) ? "Admin (permanent)" : "Admin"}</option>
                            {me.founder && <option value="founder">Founder</option>}
                          </SubmitSelect>
                        </form>
                      )}
                    </td>
                    <td>{x.lastLoginAt ? fmt(x.lastLoginAt, true) : <span className="te-count">inscription non terminée</span>}</td>
                    <td>{fmt(x.createdAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="footnote">
        Nom affiché : celui du ticketing (« Posée par », « Pour qui ») ; vide, c&apos;est le prénom tiré de l&apos;adresse (en gris).
        Rôle : changez-le dans la liste déroulante, il s&apos;enregistre aussitôt. Founder = échelon au-dessus d&apos;admin,
        pour les contenus réservés aux associés : seul un founder nomme ou retire un founder (les founders permanents sont
        définis par la variable FOUNDER_EMAILS sur Railway). Vous pouvez nommer autant d&apos;admins que vous voulez, parmi les adresses @demo.example (un invité extérieur ne peut pas l&apos;être). Les admins permanents sont définis par la variable ADMIN_EMAILS
        sur Railway. Vous ne pouvez pas vous retirer votre propre rôle : demandez-le à un autre admin. Le changement
        s&apos;applique à la prochaine page chargée, sans reconnexion.
      </p>
    </section>
  );
}
