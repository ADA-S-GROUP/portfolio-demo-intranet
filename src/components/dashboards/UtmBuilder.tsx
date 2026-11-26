"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { InfoTip } from "@/components/InfoTip";
import { deleteUtmLink, saveUtmLink } from "@/app/(app)/dashboards/acquisition/utm/actions";
import {
  DESTINATIONS,
  MEDIUMS,
  PARAM_INFO,
  SOURCES,
  TEMPLATES,
  UTM_PARAMS,
  buildUtmUrl,
  checkValues,
  slugify,
  todayStamp,
  utmQuery,
  type UtmParam,
  type UtmValues,
} from "@/lib/utm";
import type { UsedValue, UtmLinkRow, UtmUsage } from "@/lib/queries/utm";

const EMPTY: UtmValues = { utm_source: "", utm_medium: "", utm_campaign: "", utm_content: "", utm_term: "" };
const STANDARD: Partial<Record<UtmParam, { value: string; use: string }[]>> = { utm_source: SOURCES, utm_medium: MEDIUMS };
const DATE_SUFFIX = /_\d{4}-\d{2}-\d{2}$/;
const frDay = (d: string) => d.slice(0, 10).split("-").reverse().join("/");
const DATETIME = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Paris" });

/** Usage d'une valeur, en clair : « 12 leads · dernier le 03/11/2026 ». */
function usageText(u: UsedValue): string {
  const parts: string[] = [];
  if (u.leads) parts.push(`${u.leads} lead${u.leads > 1 ? "s" : ""}`);
  if (u.links) parts.push(`${u.links} lien${u.links > 1 ? "s" : ""} créé${u.links > 1 ? "s" : ""}`);
  if (u.last) parts.push(`dernier le ${frDay(u.last)}`);
  return parts.join(" · ");
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    window.prompt("Copiez :", text);
    return false;
  }
}

/**
 * Générateur de liens UTM : on choisit le cas (modèle par canal de la nomenclature), qui remplit source et medium et
 * explique quoi mettre dans le reste ; chaque champ propose les valeurs de la nomenclature puis celles déjà vues dans
 * Attio et dans les liens générés (celles de la source choisie d'abord), et se met au format à la saisie.
 */
export function UtmBuilder({ usage, destinations, links }: { usage: UtmUsage; destinations: string[]; links: UtmLinkRow[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [templateKey, setTemplateKey] = useState("");
  const [destination, setDestination] = useState(DESTINATIONS[0]);
  const [values, setValues] = useState<UtmValues>(EMPTY);
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const template = TEMPLATES.find((t) => t.key === templateKey) ?? null;
  const ads = !!template?.ads;

  const chooseTemplate = (key: string) => {
    setTemplateKey(key);
    setError(null);
    const t = TEMPLATES.find((x) => x.key === key);
    if (!t) return;
    // On garde ce que le modèle n'impose pas, sauf les valeurs dynamiques d'un modèle de pubs
    setValues((v) => {
      const next = { ...v };
      for (const p of UTM_PARAMS) if (/[{}]/.test(next[p])) next[p] = "";
      return { ...next, ...t.fixed };
    });
  };
  const set = (p: UtmParam, raw: string) => {
    setError(null);
    setValues((v) => ({ ...v, [p]: slugify(raw) }));
  };
  const addDate = () => setValues((v) => ({ ...v, utm_campaign: `${v.utm_campaign.replace(DATE_SUFFIX, "").replace(/[_-]+$/, "")}${v.utm_campaign ? "_" : ""}${todayStamp()}` }));

  const issues = checkValues(values);
  const blocking = UTM_PARAMS.some((p) => issues[p] && (issues[p] === "À renseigner." || issues[p]!.startsWith("Minuscules")));
  const url = ads ? utmQuery(values) : buildUtmUrl(destination, values);
  const destOk = ads || /^https?:\/\/\S+$/i.test(destination.trim());

  /** Suggestions d'un champ : la nomenclature d'abord, puis les valeurs déjà utilisées (de la source choisie d'abord). */
  const suggestions = useMemo(() => {
    const out = {} as Record<UtmParam, { value: string; label: string }[]>;
    const src = values.utm_source;
    for (const p of UTM_PARAMS) {
      const std = STANDARD[p] ?? [];
      const seen = new Set(std.map((s) => s.value));
      const used = usage[p].filter((u) => !seen.has(u.value));
      const ranked = p === "utm_source" || p === "utm_medium" || !src ? used : [...used.filter((u) => u.sources.includes(src)), ...used.filter((u) => !u.sources.includes(src))];
      const usedByValue = new Map(usage[p].map((u) => [u.value, u]));
      out[p] = [
        ...std.map((s) => {
          const u = usedByValue.get(s.value);
          return { value: s.value, label: `${s.use}${u ? ` · ${usageText(u)}` : ""}` };
        }),
        ...ranked.map((u) => ({ value: u.value, label: `${std.length ? "Hors nomenclature · " : ""}${usageText(u)}` })),
      ];
    }
    return out;
  }, [usage, values.utm_source]);

  /** Valeurs déjà utilisées avec la source choisie, en raccourcis cliquables (les plus récentes). */
  const recentFor = (p: UtmParam) =>
    values.utm_source ? usage[p].filter((u) => u.sources.includes(values.utm_source) && u.value !== values[p]).slice(0, 6) : [];

  const copy = async () => {
    if (!url || blocking || !destOk) return;
    setError(null);
    if (ads) {
      if (await copyText(url)) flash("params");
      return;
    }
    // Copie immédiate (geste de l'utilisateur), puis enregistrement dans l'historique
    await copyText(url);
    flash("link");
    start(async () => {
      const r = await saveUtmLink({ template: templateKey || null, destination, values, note });
      if (r.error) setError(r.error);
      else router.refresh();
    });
  };
  const flash = (k: string) => {
    setCopied(k);
    setTimeout(() => setCopied(null), 1800);
  };
  const reuse = (l: UtmLinkRow) => {
    try {
      const u = new URL(l.url);
      const next = { ...EMPTY };
      for (const p of UTM_PARAMS) next[p] = u.searchParams.get(p) ?? "";
      setValues(next);
      setDestination(l.destination);
      setTemplateKey(l.template ?? "");
      setNote("");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      /* lien illisible : rien */
    }
  };

  const destList = [...new Set([...DESTINATIONS, ...destinations])];

  return (
    <>
      <div className="utm-card">
        <div className="utm-step">
          <label className="filter utm-wide">
            <span>1. À quoi va servir ce lien ?</span>
            <select value={templateKey} onChange={(e) => chooseTemplate(e.target.value)}>
              <option value="">Choisissez le cas, ou remplissez librement…</option>
              <optgroup label="Lien à partager">
                {TEMPLATES.filter((t) => !t.ads).map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
              </optgroup>
              <optgroup label="Pubs : paramètres à coller dans le gestionnaire">
                {TEMPLATES.filter((t) => t.ads).map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
              </optgroup>
            </select>
          </label>
          {template?.where && <p className="utm-where">{template.where}</p>}
        </div>

        {!ads && (
          <div className="utm-step">
            <label className="filter utm-wide">
              <span>
                2. Où mène le lien ? <InfoTip text="La page de destination : le formulaire d'inscription, le site, une page d'opération… Les UTM sont ajoutés à la fin, ceux déjà présents sont remplacés." />
              </span>
              <input list="utm-destinations" value={destination} placeholder="https://…" onChange={(e) => setDestination(e.target.value)} />
              <datalist id="utm-destinations">
                {destList.map((d) => <option key={d} value={d} />)}
              </datalist>
            </label>
            {!destOk && destination && <p className="utm-issue">La destination doit commencer par https://.</p>}
          </div>
        )}

        <div className="utm-step">
          <span className="utm-step-title">{ads ? "2" : "3"}. Les paramètres.</span>
          <div className="utm-params">
            {UTM_PARAMS.map((p) => {
              const info = PARAM_INFO[p];
              const hint = template?.hints[p];
              const fixed = template?.fixed[p] !== undefined;
              const changed = fixed && values[p] !== template!.fixed[p];
              const recent = fixed ? [] : recentFor(p);
              const std = STANDARD[p]?.find((s) => s.value === values[p]);
              return (
                <div key={p} className="utm-param">
                  <div className="utm-param-head">
                    <code className="utm-key">{p}</code>
                    <span className="utm-label">{info.label}{info.required ? "" : " (facultatif)"}</span>
                    <InfoTip text={`${info.role} Exemple : ${info.example}.`} />
                  </div>
                  <div className="utm-param-input">
                    <input
                      list={`utm-list-${p}`}
                      value={values[p]}
                      placeholder={hint?.example ?? info.example}
                      onChange={(e) => set(p, e.target.value)}
                      className={fixed && !changed ? "utm-fixed" : undefined}
                      aria-label={p}
                    />
                    <datalist id={`utm-list-${p}`}>
                      {suggestions[p].map((s) => <option key={s.value} value={s.value} label={s.label} />)}
                    </datalist>
                    {p === "utm_campaign" && !ads && (
                      <button type="button" className="btn-secondary btn-small utm-date" onClick={addDate} title="Ajoute ou remplace la date à la fin de la campagne">
                        + date du jour
                      </button>
                    )}
                  </div>
                  <div className="utm-param-help">
                    {fixed && !changed && <span className="utm-ok">Imposé par la nomenclature pour ce cas.</span>}
                    {changed && <span className="utm-warn">Différent du modèle ({template!.fixed[p]}).</span>}
                    {hint && <span>{hint.text}{hint.example ? <> · ex. <code>{hint.example}</code></> : null}{template?.dated && p === "utm_campaign" ? " (bouton « + date du jour »)" : ""}</span>}
                    {!hint && !fixed && !values[p] && <span>Ex. <code>{info.example}</code></span>}
                    {std && !fixed && <span>{std.use}.</span>}
                    {values[p] && issues[p] && <span className="utm-issue">{issues[p]}</span>}
                  </div>
                  {recent.length > 0 && (
                    <div className="utm-chips" aria-label={`Déjà utilisées avec ${values.utm_source}`}>
                      <span className="utm-chips-title">Déjà utilisées avec {values.utm_source} :</span>
                      {recent.map((u) => (
                        <button key={u.value} type="button" className="utm-chip" title={usageText(u)} onClick={() => set(p, u.value)}>
                          {u.value}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {!ads && (
          <label className="filter utm-wide">
            <span>Note pour l&apos;historique (facultatif)</span>
            <input value={note} maxLength={300} placeholder="Encart dans la newsletter du 7 septembre, envoyé à Julie…" onChange={(e) => setNote(e.target.value)} />
          </label>
        )}

        <div className="utm-result">
          <span className="utm-step-title">{ads ? "Paramètres à coller." : "Lien final."}</span>
          {url && destOk ? <code className="utm-url">{url}</code> : <p className="utm-empty">Renseignez {ads ? "" : "la destination, "}la source, le medium et la campagne.</p>}
          <div className="utm-result-actions">
            <button type="button" className="btn-primary btn-small" disabled={!url || blocking || !destOk || pending} onClick={copy}>
              {copied ? "Copié ✓" : ads ? "Copier les paramètres →" : "Copier le lien →"}
            </button>
            {!ads && url && destOk && !blocking && (
              <a href={url} target="_blank" rel="noreferrer" className="btn-secondary btn-small">Tester ↗</a>
            )}
            {!ads && <span className="utm-hint">Le lien copié est gardé dans l&apos;historique ci-dessous.</span>}
          </div>
          {error && <p className="msg msg-error" role="alert">{error}</p>}
        </div>
      </div>

      <h2 className="section-title">Liens déjà créés.</h2>
      <p className="section-text">Les derniers liens copiés depuis cette page. « Reprendre » remplit le formulaire avec ses valeurs, pour une déclinaison.</p>
      {links.length === 0 ? (
        <div className="card-empty">Aucun lien pour l&apos;instant : le premier lien copié apparaîtra ici.</div>
      ) : (
        <ul className="lk-list">
          {links.map((l) => (
            <li key={l.id} className="lk-line">
              <span className="utm-hist-date">{DATETIME.format(new Date(l.createdAt))}</span>
              <span className="lk-pill">{l.source} · {l.medium}</span>
              <strong className="utm-hist-campaign">{l.campaign}</strong>
              {l.note && <span className="lk-note-text">{l.note}</span>}
              {l.author && <span className="lk-note-text">par {l.author}</span>}
              <span className="lk-actions">
                <button type="button" className="btn-link" onClick={async () => { if (await copyText(l.url)) flash(l.id); }}>
                  {copied === l.id ? "Copié ✓" : "Copier"}
                </button>
                <button type="button" className="btn-link" onClick={() => reuse(l)}>Reprendre</button>
                <button
                  type="button"
                  className="btn-link"
                  disabled={pending}
                  onClick={() => {
                    if (!window.confirm("Retirer ce lien de l'historique ? Le lien continue de fonctionner.")) return;
                    start(async () => {
                      await deleteUtmLink(l.id);
                      router.refresh();
                    });
                  }}
                >
                  Retirer
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
