import type { DashboardFilters } from "@/lib/filters";
import type { FilterOptions } from "@/lib/queries/dashboards";

type Segment = Partial<Pick<DashboardFilters, "expert" | "l1" | "l2" | "channel">>;

/**
 * Listes déroulantes des sources renseignées dans Attio (source trackée niveaux 1 et 2, lead channel). Partagées par
 * le formulaire de filtres et celui de la comparaison (Vue globale). Lead channel absent tant que la colonne n'existe pas.
 */
export function SourceSelects({ filters, options }: { filters: Segment; options: FilterOptions }) {
  return (
    <>
      <label className="filter">
        <span>Source trackée (niv. 1)</span>
        <select name="l1" defaultValue={filters.l1 ?? ""}>
          <option value="">Toutes</option>
          {options.l1.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
      <label className="filter">
        <span>Source trackée (niv. 2)</span>
        <select name="l2" defaultValue={filters.l2 ?? ""}>
          <option value="">Toutes</option>
          {options.l2.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
      {options.channels.length > 0 && (
        <label className="filter">
          <span>Lead channel</span>
          <select name="lc" defaultValue={filters.channel ?? ""}>
            <option value="">Tous</option>
            {options.channels.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
      )}
    </>
  );
}

export type OperationChoice = { id: string; name: string; status: string | null };

/** Liste déroulante Opération : leads ayant souscrit (toutes étapes) à l'opération. Ouvertes d'abord (ordre de getOperationOptions). */
export function OperationSelect({ value, operations }: { value: string | null | undefined; operations: OperationChoice[] }) {
  return (
    <label className="filter">
      <span>Opération</span>
      <select name="operation" defaultValue={value ?? ""}>
        <option value="">Toutes</option>
        {operations.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    </label>
  );
}

/** Liste déroulante conseiller. */
export function ExpertSelect({ expert, options }: { expert: string | null | undefined; options: FilterOptions }) {
  return (
    <label className="filter">
      <span>Conseiller</span>
      <select name="expert" defaultValue={expert ?? ""}>
        <option value="">Tous</option>
        {options.experts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}

/**
 * Filtres d'un tableau de bord, en formulaire GET : l'état vit dans l'URL (partageable, sans JavaScript).
 * `segments` = listes affichées : true = conseiller, Assigné à et sources Attio ; « sources » = conseiller et
 * sources Attio ; « expert » = conseiller seul ; false = aucune.
 * `granularity` = afficher le choix hebdomadaire / mensuel ; `hidden` = paramètres à conserver (ex. base de cohorte).
 */
export function FiltersForm({
  action,
  filters,
  options,
  segments = true,
  granularity = true,
  hidden = {},
  operations,
}: {
  action: string;
  filters: Pick<DashboardFilters, "from" | "to" | "expert"> & Partial<DashboardFilters>;
  options?: FilterOptions;
  segments?: boolean | "expert" | "sources";
  granularity?: boolean;
  hidden?: Record<string, string>;
  /** Opérations proposées dans le filtre Opération (absent = pas de filtre). */
  operations?: OperationChoice[];
}) {
  const [path, hash] = action.split("#");
  const resetQuery = new URLSearchParams(hidden).toString();
  const resetHref = `${path}${resetQuery ? `?${resetQuery}` : ""}${hash ? `#${hash}` : ""}`;
  return (
    <form method="get" action={action} className="filters">
      {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <label className="filter">
        <span>Du</span>
        <input type="date" name="du" defaultValue={filters.from ?? ""} />
      </label>
      <label className="filter">
        <span>Au</span>
        <input type="date" name="au" defaultValue={filters.to ?? ""} />
      </label>
      {granularity && (
        <label className="filter">
          <span>Période</span>
          <select name="g" defaultValue={filters.granularity === "month" ? "mois" : "semaine"}>
            <option value="semaine">Hebdomadaire</option>
            <option value="mois">Mensuelle</option>
          </select>
        </label>
      )}
      {segments && options && <ExpertSelect expert={filters.expert} options={options} />}
      {segments === true && options && (
        <label className="filter">
          <span>Assigné à</span>
          <select name="assigne" defaultValue={filters.assigned ?? ""}>
            <option value="">Tous</option>
            {options.assignees.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
      )}
      {(segments === true || segments === "sources") && options && <SourceSelects filters={filters} options={options} />}
      {operations && <OperationSelect value={filters.operation} operations={operations} />}
      <div className="filter-actions">
        <button type="submit" className="btn-primary btn-small">Appliquer</button>
        <a href={resetHref} className="btn-link">Réinitialiser</a>
      </div>
    </form>
  );
}
