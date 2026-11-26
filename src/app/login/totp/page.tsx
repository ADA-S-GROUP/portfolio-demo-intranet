import { redirect } from "next/navigation";
import { getChallenge } from "@/lib/auth/challenge";
import { AuthShell } from "@/components/AuthShell";
import { CodeForm, LinkAction } from "@/components/AuthForms";
import { restartLogin, startRecovery, verifyTotpCode } from "../actions";

export const dynamic = "force-dynamic";

export default async function TotpPage() {
  const ch = await getChallenge("totp");
  if (!ch) redirect("/login");
  return (
    <AuthShell
      eyebrow="Double authentification"
      title="Ouvrez Google Authenticator."
      subtitle={
        <>
          Saisissez le code affiché pour <strong>{ch.email}</strong>.
        </>
      }
    >
      <CodeForm action={verifyTotpCode} label="Code de l'application" submit="Se connecter" />
      <div className="aux">
        <LinkAction action={startRecovery} label="Je n'ai plus accès à mon application" />
        <LinkAction action={restartLogin} label="Changer d'adresse" />
      </div>
    </AuthShell>
  );
}
