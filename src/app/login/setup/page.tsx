import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { getChallenge } from "@/lib/auth/challenge";
import { decrypt } from "@/lib/auth/crypto";
import { otpauthUri } from "@/lib/auth/totp";
import { config } from "@/lib/config";
import { AuthShell } from "@/components/AuthShell";
import { CodeForm, LinkAction } from "@/components/AuthForms";
import { confirmTotpSetup, restartLogin } from "../actions";

export const dynamic = "force-dynamic";

export default async function TotpSetupPage() {
  const ch = await getChallenge("totp_setup");
  if (!ch?.pendingTotpSecretEnc) redirect("/login");
  const secret = decrypt(ch.pendingTotpSecretEnc);
  const qr = await QRCode.toDataURL(otpauthUri(secret, ch.email, config.totpIssuer), {
    margin: 1,
    width: 220,
    color: { dark: "#10233f", light: "#ffffff" },
  });
  return (
    <AuthShell
      eyebrow="Première connexion"
      title="Associez Google Authenticator."
      subtitle="Une seule fois : ensuite, vous vous connecterez avec le code de l'application, sans attendre d'email."
    >
      <ol className="steps">
        <li>Dans Google Authenticator, touchez « + » puis « Scanner un code QR ».</li>
        <li>Scannez ce code, puis saisissez les 6 chiffres affichés.</li>
      </ol>
      <div className="qr">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={qr} alt="QR code d'enrôlement" width={220} height={220} />
        <details>
          <summary>Impossible de scanner ?</summary>
          <p>Choisissez « Saisir une clé de configuration » et entrez :</p>
          <code className="secret">{secret.match(/.{1,4}/g)?.join(" ")}</code>
        </details>
      </div>
      <CodeForm action={confirmTotpSetup} label="Code affiché par l'application" submit="Activer et se connecter" />
      <div className="aux">
        <LinkAction action={restartLogin} label="Annuler" />
      </div>
    </AuthShell>
  );
}
