import { demoProfiles, type CurrentUser } from "@/lib/auth/session";
import { resetDemo, setDemoProfile } from "./actions";
import { DemoProfileSelect } from "./DemoProfileSelect";

const roleLabel = (p: { email: string; isAdmin: boolean; isFounder: boolean }, domain: string) =>
  !p.email.endsWith(`@${domain}`) ? "Invité" : p.isFounder ? "Founder" : p.isAdmin ? "Admin" : "Membre";

/** Démo : bandeau en tête de toutes les pages (données fictives, profil visité, remise à zéro). */
export async function DemoBar({ user }: { user: CurrentUser }) {
  const profiles = await demoProfiles();
  const domain = user.email.split("@")[1] ?? "";
  const teamDomain = profiles.find((p) => p.isFounder)?.email.split("@")[1] ?? domain;
  return (
    <div className="demo-bar" role="note">
      <span className="demo-tag">Démo</span>
      <span className="demo-text">Données entièrement fictives. Vos modifications restent visibles pendant votre visite, puis sont effacées.</span>
      <form action={setDemoProfile} className="demo-form">
        <label htmlFor="demo-profile">Voir en tant que</label>
        <DemoProfileSelect
          current={user.id}
          options={profiles.map((p) => ({ value: p.id, label: `${p.name ?? p.email} · ${roleLabel(p, teamDomain)}` }))}
        />
      </form>
      <form action={resetDemo}>
        <button type="submit" className="demo-reset">Réinitialiser la démo</button>
      </form>
    </div>
  );
}
