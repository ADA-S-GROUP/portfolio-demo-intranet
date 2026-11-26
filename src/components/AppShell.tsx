import Link from "next/link";
import type { ReactNode } from "react";
import type { CurrentUser } from "@/lib/auth/session";
import type { navFor } from "@/lib/nav";
import { logout } from "@/app/login/actions";
import { DemoBar } from "@/demo/DemoBar";
import { Logo } from "./Logo";

/** `badges` : un nombre à côté d'une rubrique (ex. tickets non lus dans Opérations), masqué à zéro. */
export function AppShell({
  user,
  nav,
  badges = {},
  children,
}: {
  user: CurrentUser;
  nav: ReturnType<typeof navFor>;
  badges?: Record<string, number>;
  children: ReactNode;
}) {
  return (
    <div className="app">
      <DemoBar user={user} />
      <header className="topbar">
        <Link href="/" className="logo-link" aria-label="Accueil">
          <Logo />
        </Link>
        <nav className="topnav">
          {/* Au survol (ou au focus clavier), une rubrique déroule ses vues : on va droit à l'onglet voulu. */}
          {nav.map((n) => (
            <div key={n.key} className="topnav-item">
              <Link href={n.href} className="topnav-link">
                {n.label}
                {(badges[n.key] ?? 0) > 0 && <span className="tab-badge">{badges[n.key]}</span>}
              </Link>
              {n.children && n.children.length > 1 && (
                <div className="topnav-menu">
                  {n.children.map((c) => (
                    <Link key={c.href} href={c.href}>{c.label}</Link>
                  ))}
                </div>
              )}
            </div>
          ))}
        </nav>
        <div className="me">
          <span className="me-email">{user.email}</span>
          {user.role !== "member" && <span className="pill">{user.founder ? "Founder" : user.role === "admin" ? "Admin" : "Invité"}</span>}
          <form action={logout}>
            <button className="btn-secondary" type="submit">Voir la connexion</button>
          </form>
        </div>
      </header>
      <main className="content">{children}</main>
    </div>
  );
}

export function Placeholder({ eyebrow, title, text }: { eyebrow: string; title: string; text: string }) {
  return (
    <section>
      <span className="eyebrow">{eyebrow}</span>
      <h1>{title}</h1>
      <p className="subtitle">{text}</p>
      <div className="card-empty">Rubrique en construction.</div>
    </section>
  );
}
