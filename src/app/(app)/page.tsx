import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { navFor } from "@/lib/nav";
import { viewFilter } from "@/lib/auth/views";

/** Level 0 : vue d'ensemble. */
export default async function Home() {
  const user = await requireUser();
  return (
    <section>
      <span className="eyebrow">Vue d'ensemble</span>
      <h1>Bonjour.</h1>
      <p className="subtitle">Choisissez une rubrique.</p>
      <div className="tiles">
        {navFor(user.role, await viewFilter(user)).map((n) => (
          <Link key={n.key} href={n.href} className="tile">
            <span className="tile-title">{n.label}</span>
            <span className="tile-text">{n.description}</span>
            {n.status === "soon" && <span className="pill pill-gold">Bientôt</span>}
          </Link>
        ))}
      </div>
    </section>
  );
}
