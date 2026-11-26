import { AuthShell } from "@/components/AuthShell";
import { EmailForm } from "@/components/AuthForms";
import { submitEmail } from "./actions";

export const dynamic = "force-dynamic";

const REASONS: Record<string, string> = {
  bloque: "Trop d'essais : ce parcours a été annulé. Recommencez la connexion.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ raison?: string }> }) {
  // Démo : l'écran de connexion reste visible même sans connexion requise (on peut entrer directement).
  const reason = REASONS[(await searchParams).raison ?? ""];
  return (
    <AuthShell eyebrow="Connexion" title="Connexion à l'intranet." subtitle="Saisissez votre adresse email. Aucun mot de passe à retenir.">
      {reason && <p className="msg msg-error" role="alert" style={{ marginBottom: 14 }}>{reason}</p>}
      <EmailForm action={submitEmail} />
    </AuthShell>
  );
}
