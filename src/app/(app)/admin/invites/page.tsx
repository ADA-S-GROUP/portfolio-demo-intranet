import { desc } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/session";
import { AdminTabs } from "@/components/admin/AdminTabs";
import { GuestForm } from "@/components/GuestForm";
import { addGuest, revokeGuest } from "./actions";

export const metadata = { title: "Invités — Portail Démo" };

/** Administration : invités hors @demo.example (ajout, réactivation, révocation). */
export default async function InvitesPage() {
  await requireAdmin();
  const guests = await db.select().from(schema.guestAccess).orderBy(desc(schema.guestAccess.createdAt));
  const fmt = (d: Date | null) => (d ? d.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" }) : "—");
  const status = (g: (typeof guests)[number]) =>
    g.revokedAt ? "Révoqué" : g.expiresAt && g.expiresAt < new Date() ? "Expiré" : "Actif";

  return (
    <section>
      <span className="eyebrow">Administration</span>
      <h1>Invités autorisés.</h1>
      <p className="subtitle">
        Les adresses @demo.example ont accès d&apos;office. Ajoutez ici une personne extérieure : elle se connectera
        avec son email (code puis Google Authenticator), comme l&apos;équipe.
      </p>
      <AdminTabs current="/admin/invites" />

      <h2 className="section-title">Inviter quelqu&apos;un.</h2>
      <GuestForm action={addGuest} />

      <h2 className="section-title">Invités.</h2>
      {guests.length === 0 ? (
        <div className="card-empty">Aucun invité pour l&apos;instant.</div>
      ) : (
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr><th>Email</th><th>Note</th><th>Ajouté le</th><th>Expire le</th><th>Statut</th><th /></tr>
            </thead>
            <tbody>
              {guests.map((g) => (
                <tr key={g.email}>
                  <td>{g.email}</td>
                  <td>{g.note ?? "—"}</td>
                  <td>{fmt(g.createdAt)}</td>
                  <td>{fmt(g.expiresAt)}</td>
                  <td>{status(g)}</td>
                  <td className="num">
                    {status(g) === "Actif" && (
                      <form action={revokeGuest}>
                        <input type="hidden" name="email" value={g.email} />
                        <button type="submit" className="btn-secondary">Révoquer</button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="footnote">Révoquer coupe immédiatement les sessions ouvertes. Pour réactiver, ré-ajoutez l&apos;adresse.</p>
    </section>
  );
}
