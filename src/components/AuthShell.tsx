import Link from "next/link";
import type { ReactNode } from "react";
import { DEMO } from "@/demo/config";
import { Logo } from "./Logo";

/** Mise en page des écrans de connexion : formulaire à gauche, panneau de marque à droite. */
export function AuthShell({ eyebrow, title, subtitle, children }: { eyebrow: string; title: string; subtitle: ReactNode; children: ReactNode }) {
  return (
    <main className="auth">
      <section className="auth-form">
        <Logo />
        <div className="auth-body">
          <div className="demo-auth">
            <strong>Version de démonstration.</strong> La connexion est simulée : aucun email n'est envoyé et le code{" "}
            <code>{DEMO.code}</code> est accepté à chaque étape.{" "}
            <Link href="/">Entrer directement dans le portail →</Link>
          </div>
          <span className="eyebrow">{eyebrow}</span>
          <h1>{title}</h1>
          <p className="subtitle">{subtitle}</p>
          {children}
        </div>
        <footer className="auth-foot">Démo : toutes les données affichées sont fictives.</footer>
      </section>
      <aside className="auth-panel" aria-hidden="true">
        <div className="panel-inner">
          <Logo light />
          <span className="badge">Intranet</span>
          <p className="panel-title">Le portail interne de {DEMO.company}.</p>
          <p className="panel-text">Pilotage, opérations et reporting, au même endroit.</p>
        </div>
      </aside>
    </main>
  );
}
