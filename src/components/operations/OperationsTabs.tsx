import { SectionTabs } from "@/components/SectionTabs";

/**
 * Onglets de la rubrique Opérations (vues de `NAV` visibles par l'utilisateur). `unread` = tickets qui me concernent
 * (posés par moi ou pour moi) et que je n'ai pas lus depuis leur dernier changement.
 */
export function OperationsTabs({ current, unread = 0 }: { current: string; unread?: number }) {
  return (
    <SectionTabs
      section="/operations"
      current={current}
      label="Opérations"
      extra={{
        "/operations/ticketing": unread > 0 && (
          <span className="tab-badge" title={`${unread} non lu${unread > 1 ? "s" : ""} vous concernant`}>{unread}</span>
        ),
      }}
    />
  );
}
