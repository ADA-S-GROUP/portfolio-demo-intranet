import Link from "next/link";
import { requireView } from "@/lib/auth/views";
import { FilterMultiSelect } from "@/components/calls/FilterMultiSelect";
import { ListGantt } from "@/components/calls/ListGantt";
import { DashboardTabs } from "@/components/dashboards/DashboardTabs";
import { InfoTip } from "@/components/InfoTip";
import { DEF } from "@/lib/definitions";
import { lastDays, parseFilters, type SearchParams } from "@/lib/filters";
import { fmtInt, fmtPct } from "@/lib/format";
import { getCallLists, getCallSales, getListDays, getListPerformance, type CallFilters, type ListPerf } from "@/lib/queries/calls";
import { todayParis } from "@/lib/queries/levees";

export const metadata = { title: "Calls — Portail Démo" };

const BASE = "/dashboards/calls";
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
/** Toutes les valeurs d'un paramètre répété (`?liste=A&liste=B`), sans doublon ni vide. */
const many = (v: string | string[] | undefined) => [...new Set((Array.isArray(v) ? v : v ? [v] : []).filter(Boolean))];
const frDate = (d: string) => d.split("-").reverse().join("/");
const frShort = (d: string) => frDate(d).slice(0, 5);
const nf1 = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const dec = (v: number | null) => (v == null ? "–" : nf1.format(v));

/** Seuils de « vrai échange » proposés (minutes). */
const TALK_OPTIONS = [2, 5];
/** Sous ce nombre de contacts, les taux d'une liste sont peu fiables. */
const MIN_CONTACTS = 20;
/** Une liste est « peu travaillée » si ses contacts jamais joints ont reçu moins de 2 appels en moyenne. */
const MIN_ATTEMPTS = 2;

const rate = (part: number, total: number) => (total > 0 ? part / total : 0);

/** Ordre des listes : par nom par défaut (ordre alphabétique, numéros dans l'ordre), puis les autres tris. */
const byNumber = (rank: (l: ListPerf) => number) => (a: ListPerf, b: ListPerf) => rank(a) - rank(b);
const SORTS = {
  nom: { label: "Nom", cmp: (a: ListPerf, b: ListPerf) => a.list.localeCompare(b.list, "fr", { numeric: true, sensitivity: "base" }) },
  recent: { label: "Plus récentes", cmp: byNumber((l) => -Date.parse(l.lastCall)) },
  connexion: { label: "Connexion", cmp: byNumber((l) => -rate(l.connected, l.contacts)) },
  echange: { label: "Vrais échanges", cmp: byNumber((l) => -rate(l.talks, l.contacts)) },
  avant: { label: "Tentatives avant connexion", cmp: byNumber((l) => l.attemptsBefore ?? Infinity) },
  sans: { label: "Tentatives sans connexion", cmp: byNumber((l) => l.attemptsWithout ?? Infinity) },
  contacts: { label: "Contacts", cmp: byNumber((l) => -l.contacts) },
} as const;
type Sort = keyof typeof SORTS;
const DEFAULT_SORT: Sort = "nom";

/** Tableau de bord Calls : quand chaque liste a été appelée et ce qu'elle a donné. */
export default async function CallsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireView("/dashboards/calls");
  const sp = await searchParams;
  const period = parseFilters(sp);
  const [salesOptions, listOptions] = await Promise.all([getCallSales(), getCallLists()]);
  // Une valeur inconnue (liste renommée, sales retiré) disparaît de la sélection
  const sales = many(sp.sales).filter((v) => salesOptions.some((o) => o.value === v));
  const listNames = many(sp.liste).filter((v) => listOptions.some((o) => o.value === v));
  const talkMin = TALK_OPTIONS.includes(Number(one(sp.seuil))) ? Number(one(sp.seuil)) : TALK_OPTIONS[0];
  const sort: Sort = one(sp.tri) in SORTS ? (one(sp.tri) as Sort) : DEFAULT_SORT;
  const filters: CallFilters = { from: period.from, to: period.to, sales, lists: listNames, talkSeconds: talkMin * 60 };

  const [{ lists, total }, days] = await Promise.all([getListPerformance(filters), getListDays(filters)]);
  const byRecent = [...lists].sort((a, b) => a.firstCall.localeCompare(b.firstCall));
  const sorted = [...lists].sort(SORTS[sort].cmp);
  const avgConn = total ? rate(total.connected, total.contacts) : 0;
  const avgTalk = total ? rate(total.talks, total.contacts) : 0;
  const avgBefore = total?.attemptsBefore ?? null;

  const href = (params: Record<string, string | string[] | null>, hash = "") => {
    const u = new URLSearchParams();
    const cur: Record<string, string | string[] | null> = {
      du: period.from, au: period.to, sales, liste: listNames, seuil: talkMin === TALK_OPTIONS[0] ? null : String(talkMin), tri: sort === DEFAULT_SORT ? null : sort,
    };
    for (const [k, v] of Object.entries({ ...cur, ...params })) for (const x of Array.isArray(v) ? v : v ? [v] : []) u.append(k, x);
    const q = u.toString();
    return `${BASE}${q ? `?${q}` : ""}${hash}`;
  };
  const preset = (n: number) => href({ du: lastDays(n).du, au: lastDays(n).au });
  const cmp = (v: number, avg: number, higherIsBetter = true) => {
    if (avg <= 0) return "";
    const r = v / avg;
    const good = higherIsBetter ? r >= 1.2 : r <= 0.8;
    const bad = higherIsBetter ? r <= 0.8 : r >= 1.2;
    return good ? "calls-good" : bad ? "calls-bad" : "";
  };

  return (
    <section className="pv">
      <span className="eyebrow">Tableaux de bord</span>
      <h1>Performance des listes d&apos;appel.</h1>
      <p className="subtitle">Quand chaque liste a été appelée par les sales, et ce qu&apos;elle a donné.</p>
      <DashboardTabs current={BASE} />

      <form method="get" action={BASE} className="filters">
        <label className="filter"><span>Du</span><input type="date" name="du" defaultValue={period.from ?? ""} /></label>
        <label className="filter"><span>Au</span><input type="date" name="au" defaultValue={period.to ?? ""} /></label>
        <FilterMultiSelect name="liste" label="Liste" allLabel="Toutes" plural="listes" options={listOptions} values={listNames} searchable />
        <FilterMultiSelect name="sales" label="Sales" allLabel="Tous" plural="sales" options={salesOptions} values={sales} />
        <label className="filter">
          <span>Vrai échange à partir de</span>
          <select name="seuil" defaultValue={String(talkMin)}>
            {TALK_OPTIONS.map((m) => <option key={m} value={m}>{m} minutes</option>)}
          </select>
        </label>
        {sort !== DEFAULT_SORT && <input type="hidden" name="tri" value={sort} />}
        <div className="filter-actions">
          <button type="submit" className="btn-primary btn-small">Appliquer</button>
          <a href={BASE} className="btn-link">Réinitialiser</a>
        </div>
      </form>
      <div className="presets">
        <Link href={preset(30)}>30 derniers jours</Link>
        <Link href={preset(90)}>90 derniers jours</Link>
        <Link href={href({ du: null, au: null })}>Depuis le début</Link>
      </div>

      {total && (
        <div className="lv-hero calls-hero">
          <div className="lv-levels calls-kpis">
            <div className="lv-level">
              <span className="lv-level-label">Contacts appelés<InfoTip text={DEF.callsContacts} /></span>
              <span className="lv-level-value">{fmtInt(total.contacts)}</span>
              <span className="lv-level-sub">{fmtInt(total.calls)} appels · {fmtInt(lists.length)} listes</span>
            </div>
            <div className="lv-level">
              <span className="lv-level-label">Connexion<InfoTip text={DEF.callsConnexion} /></span>
              <span className="lv-level-value">{fmtPct(total.connected, total.contacts)}</span>
              <span className="lv-level-sub">{fmtInt(total.connected)} contacts joints</span>
            </div>
            <div className="lv-level">
              <span className="lv-level-label">Vrais échanges ({talkMin} min +)<InfoTip text={DEF.callsEchange} /></span>
              <span className="lv-level-value">{fmtPct(total.talks, total.contacts)}</span>
              <span className="lv-level-sub">{fmtPct(total.talks, total.connected)} des contacts joints</span>
            </div>
            <div className="lv-level">
              <span className="lv-level-label">Tentatives avant connexion<InfoTip text={DEF.callsAvant} /></span>
              <span className="lv-level-value">{dec(total.attemptsBefore)}</span>
              <span className="lv-level-sub">à quel point la liste répond</span>
            </div>
            <div className="lv-level">
              <span className="lv-level-label">Tentatives sans connexion<InfoTip text={DEF.callsSans} /></span>
              <span className="lv-level-value">{dec(total.attemptsWithout)}</span>
              <span className="lv-level-sub">à quel point la liste a été travaillée</span>
            </div>
          </div>
        </div>
      )}

      <h2 className="section-title">Calendrier des listes.</h2>
      <p className="section-text">
        Du premier au dernier appel de chaque liste ; chaque graduation est un jour d&apos;appel. La couleur compare le
        taux de connexion de la liste à la moyenne de la sélection ({fmtPct(avgConn, 1)}). Cliquez une ligne pour son détail.
      </p>
      <div className="chart-card op-gantt">
        <ListGantt lists={byRecent} days={days} avgRate={avgConn} today={todayParis()} />
      </div>

      <h2 className="section-title" id="listes">Performance par liste.</h2>
      <p className="section-text">
        Beaucoup de tentatives avant connexion : la liste répond mal. Peu de tentatives sans connexion : la liste n&apos;a
        pas été assez travaillée, il reste du potentiel. Cellules en or : nettement au-dessus de la moyenne ; en rouge :
        nettement en dessous. Les listes de moins de {MIN_CONTACTS} contacts sont grisées (taux peu fiables).
      </p>
      <nav className="pv-sort" aria-label="Trier les listes">
        {(Object.keys(SORTS) as Sort[]).map((k) => (
          <Link key={k} href={href({ tri: k === DEFAULT_SORT ? null : k }, "#listes")} className={k === sort ? "pv-sort-item pv-sort-active" : "pv-sort-item"}>
            {SORTS[k].label}
          </Link>
        ))}
      </nav>
      {sorted.length === 0 ? (
        <div className="card-empty">Aucune liste appelée sur cette période.</div>
      ) : (
        <div className="table-scroll">
          <table className="table table-compact calls-table">
            <thead>
              <tr>
                <th>Liste</th>
                <th>Période</th>
                <th className="num">Contacts</th>
                <th className="num">Appels</th>
                <th className="num">Tent. avant connexion<InfoTip text={DEF.callsAvant} /></th>
                <th className="num">Tent. sans connexion<InfoTip text={DEF.callsSans} /></th>
                <th className="num">Connexion<InfoTip text={DEF.callsConnexion} /></th>
                <th className="num">Échanges {talkMin} min +<InfoTip text={DEF.callsEchange} /></th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((l) => {
                const idx = byRecent.indexOf(l);
                const small = l.contacts < MIN_CONTACTS;
                const conn = rate(l.connected, l.contacts);
                const talk = rate(l.talks, l.contacts);
                const underWorked = l.attemptsWithout != null && l.attemptsWithout < MIN_ATTEMPTS && l.contacts - l.connected >= 10;
                return (
                  <tr key={l.list} id={`liste-${idx}`} className={small ? "calls-small" : undefined}>
                    <td className="calls-list">
                      <span className="calls-list-name">{l.list}</span>
                      <span className="cell-sub">{l.sales}</span>
                    </td>
                    <td>
                      {l.firstCall === l.lastCall ? `le ${frShort(l.firstCall)}` : `${frShort(l.firstCall)} → ${frShort(l.lastCall)}`}
                      <span className="cell-sub">{l.activeDays} jour{l.activeDays > 1 ? "s" : ""} d&apos;appel</span>
                    </td>
                    <td className="num">{fmtInt(l.contacts)}</td>
                    <td className="num">{fmtInt(l.calls)}</td>
                    <td className={`num ${small || l.attemptsBefore == null || avgBefore == null ? "" : cmp(l.attemptsBefore, avgBefore, false)}`}>{dec(l.attemptsBefore)}</td>
                    <td className="num">
                      {dec(l.attemptsWithout)}
                      {underWorked && <span className="calls-flag">peu travaillée</span>}
                    </td>
                    <td className={`num ${small ? "" : cmp(conn, avgConn)}`}>
                      {fmtPct(l.connected, l.contacts)}
                      <span className="cell-sub">{fmtInt(l.connected)} joint{l.connected > 1 ? "s" : ""}</span>
                    </td>
                    <td className={`num ${small ? "" : cmp(talk, avgTalk)}`}>
                      {fmtPct(l.talks, l.contacts)}
                      <span className="cell-sub">{l.connected > 0 ? `${fmtPct(l.talks, l.connected)} des joints` : "–"}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <p className="footnote">
        Source : appels Sonik synchronisés dans Attio (mart_calls). Appels sortants rattachés à une séquence ;
        contact = numéro appelé ; sales = numéro appelant, via la table de correspondance des numéros.
        {period.from || period.to ? ` Période : ${period.from ? `du ${frDate(period.from)}` : ""}${period.to ? ` au ${frDate(period.to)}` : ""}.` : ""}
      </p>
    </section>
  );
}
