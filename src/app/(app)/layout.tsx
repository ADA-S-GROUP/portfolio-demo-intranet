import type { ReactNode } from "react";
import { requireUser } from "@/lib/auth/session";
import { AppShell } from "@/components/AppShell";
import { countUnreadForMe } from "@/lib/queries/tickets";
import { viewFilter } from "@/lib/auth/views";
import { navFor } from "@/lib/nav";

export const dynamic = "force-dynamic";

/** Tout ce qui est sous (app)/ exige une session valide. */
export default async function ProtectedLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  // Pastille de la rubrique Opérations : tickets qui me concernent et que je n'ai pas lus.
  const canSee = await viewFilter(user);
  const unread = canSee("/operations/ticketing") ? await countUnreadForMe(user.id, user.email).catch(() => 0) : 0;
  return (
    <AppShell user={user} nav={navFor(user.role, canSee)} badges={{ "/operations": unread }}>
      {children}
    </AppShell>
  );
}
