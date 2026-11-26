import { redirect } from "next/navigation";
import { getChallenge } from "@/lib/auth/challenge";
import { AuthShell } from "@/components/AuthShell";
import { CodeForm, LinkAction } from "@/components/AuthForms";
import { resendCode, restartLogin, verifyEmailCode } from "../actions";

export const dynamic = "force-dynamic";

export default async function EmailCodePage() {
  const ch = await getChallenge("email_code");
  if (!ch) redirect("/login");
  const reset = ch.purpose === "reset";
  return (
    <AuthShell
      eyebrow={reset ? "Réinitialisation" : "Vérification"}
      title="Consultez votre boîte mail."
      subtitle={
        <>
          Si <strong>{ch.email}</strong> est autorisée, un code à 6 chiffres vient d'y être envoyé. Il est valable 5 minutes.
        </>
      }
    >
      <CodeForm action={verifyEmailCode} label="Code reçu par email" submit="Valider" />
      <div className="aux">
        <LinkAction action={resendCode} label="Renvoyer un code" />
        <LinkAction action={restartLogin} label="Changer d'adresse" />
      </div>
    </AuthShell>
  );
}
