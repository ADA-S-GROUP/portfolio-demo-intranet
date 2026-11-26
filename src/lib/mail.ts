import "server-only";
import { config } from "./config";

type Mail = { to: string; subject: string; html: string; text: string };

/** Envoi transactionnel via l'API Brevo. En local sans clé : le mail est affiché dans la console. */
export async function sendMail(mail: Mail): Promise<void> {
  const { brevoApiKey, fromEmail, fromName } = config.mail;
  // Démo : aucun email n'est jamais envoyé.
  if (!brevoApiKey || process.env.DEMO_SEND_MAIL !== "1") {
    console.info(`\n[mail:dev] → ${mail.to}\n${mail.subject}\n${mail.text}\n`);
    return;
  }
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": brevoApiKey, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender: { email: fromEmail, name: fromName },
      to: [{ email: mail.to }],
      subject: mail.subject,
      htmlContent: mail.html,
      textContent: mail.text,
      tags: ["intranet-auth"],
    }),
  });
  if (!res.ok) throw new Error(`Brevo ${res.status}: ${await res.text()}`);
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Gabarit sobre, charte de la démo : H1 + sous-titre, bloc sombre porteur du code, bloc gris d'aide. */
function layout(opts: { preheader: string; title: string; subtitle: string; eyebrow: string; block: string; help: string }) {
  return `<!doctype html><html lang="fr"><body style="margin:0;background:#fff;font-family:'Satoshi',Helvetica,Arial,sans-serif;color:#262626;line-height:1.5">
<span style="display:none;max-height:0;overflow:hidden">${esc(opts.preheader)}</span>
<div style="max-width:560px;margin:0 auto;padding:28px 16px">
  <div style="font-size:12px;font-weight:700;letter-spacing:0.18em;color:#10233f">PORTAIL DÉMO</div>
  <h1 style="font-size:26px;letter-spacing:-0.01em;color:#10233f;margin:24px 0 4px">${esc(opts.title)}</h1>
  <p style="font-size:15px;color:#737373;margin:0 0 20px">${esc(opts.subtitle)}</p>
  <div style="background:linear-gradient(135deg,#10233f 0%,#1d3a5f 100%);border-radius:16px;padding:22px 24px">
    <span style="display:inline-block;padding:3px 11px;border-radius:100px;background:rgba(42, 157, 143,.15);color:#2a9d8f;font-size:10px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase">${esc(opts.eyebrow)}</span>
    ${opts.block}
  </div>
  <div style="background:#fafafa;border-radius:12px;padding:14px 18px;margin-top:16px;font-size:12px;color:#737373">${opts.help}</div>
</div></body></html>`;
}

export function loginCodeEmail(code: string, purpose: "login" | "reset"): Omit<Mail, "to"> {
  const reset = purpose === "reset";
  const title = reset ? "Réinitialisation de votre double authentification." : "Votre code de connexion.";
  return {
    subject: `${code} — votre code Portail Démo`,
    text: `${title}\n\nCode : ${code}\nValable 5 minutes, à usage unique.\n\nSi vous n'êtes pas à l'origine de cette demande, ignorez ce message.`,
    html: layout({
      preheader: `Code ${code}, valable 5 minutes.`,
      title,
      subtitle: "Saisissez ce code sur l'écran de connexion de l'intranet.",
      eyebrow: "Code à usage unique",
      block: `<div style="font-size:34px;font-weight:700;letter-spacing:0.3em;color:#fff;margin-top:14px">${esc(code)}</div>
              <p style="font-size:13px;color:#c9c9c9;margin:8px 0 0">Valable 5 minutes.</p>`,
      help: "Vous n'êtes pas à l'origine de cette demande ? Ignorez ce message : sans ce code, personne ne peut se connecter à votre place.",
    }),
  };
}

export function totpResetNoticeEmail(): Omit<Mail, "to"> {
  return {
    subject: "Double authentification réinitialisée — Portail Démo",
    text: "Une nouvelle application d'authentification vient d'être associée à votre compte Portail Démo. Si ce n'est pas vous, prévenez immédiatement l'administrateur.",
    html: layout({
      preheader: "Une nouvelle application d'authentification a été associée à votre compte.",
      title: "Double authentification réinitialisée.",
      subtitle: "Une nouvelle application d'authentification est associée à votre compte.",
      eyebrow: "Sécurité",
      block: `<p style="font-size:14px;color:#c9c9c9;margin:14px 0 0">L'ancien enrôlement Google Authenticator ne fonctionne plus.</p>`,
      help: "Ce n'est pas vous ? Prévenez immédiatement l'administrateur de l'intranet.",
    }),
  };
}
