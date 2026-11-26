/**
 * Démo : création du schéma et chargement des données fictives dans une base PGlite vide.
 */
import type { PGlite } from "@electric-sql/pglite";
import { APP_DDL } from "../sql/app";
import { EXTERNAL_DDL, MARTS_DDL } from "../sql/external";
import { buildWorld, dayStr, tsStr, DAY, type World } from "./world";
import { seedApp } from "./app";
import { seedDocs } from "./docs";

type Row = Record<string, unknown>;

const lit = (v: unknown): string => {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "NULL";
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v === "object") return `'${JSON.stringify(v).replace(/'/g, "''")}'`;
  return `'${String(v).replace(/'/g, "''")}'`;
};

/** INSERT par paquets (valeurs littérales : les données sont générées ici, jamais saisies). */
export async function insert(pg: PGlite, table: string, rows: Row[], columns?: string[]) {
  if (!rows.length) return;
  const cols = columns ?? Object.keys(rows[0]);
  for (let i = 0; i < rows.length; i += 400) {
    const chunk = rows.slice(i, i + 400);
    const values = chunk.map((r) => `(${cols.map((c) => lit(r[c])).join(",")})`).join(",\n");
    await pg.exec(`INSERT INTO ${table} (${cols.map((c) => `"${c}"`).join(",")}) VALUES ${values};`);
  }
}

export async function seed(pg: PGlite) {
  await pg.exec(APP_DDL);
  await pg.exec(EXTERNAL_DDL);
  const w = buildWorld();
  await seedExternal(pg, w);
  await pg.exec(MARTS_DDL);
  await seedApp(pg, w);
  await seedDocs(pg, w);
  await pg.exec("ANALYZE;");
}

async function seedExternal(pg: PGlite, w: World) {
  const { rng, members, experts, operations, people, profiles, accounts, investments, now, today } = w;

  await insert(pg, "obj_workspace_users", members.map((m) => ({ member_id: m.id, full_name: `${m.first} ${m.last}`, email_address: m.email })));
  await insert(
    pg,
    "obj_operations",
    operations.map((o) => ({ record_id: o.id, deal_name: o.name, hub_status: o.status, target_amount: o.target, created_at: tsStr(o.created), is_deleted: false })),
  );
  await insert(pg, "obj_people", people.map(({ created: _c, expert: _e, ...p }) => p));
  await insert(pg, "obj_profile_hub", profiles);
  await insert(pg, "obj_accounts", accounts);
  await insert(pg, "obj_investments", investments);

  /* Appels sortants (90 derniers jours), par séquence d'appel. */
  const callers = experts.slice(0, 5);
  await insert(pg, "sales_phone_mapping", callers.map((m) => ({ caller_phone: m.phone, sales_full_name: `${m.first} ${m.last}` })));
  const phones = people.map((p) => p.phone_number as string | null).filter(Boolean) as string[];
  const lists = Array.from({ length: 8 }, (_, i) => ({ name: `Liste ${i + 1}`, start: now - (95 - i * 11) * DAY, len: (18 + rng.int(0, 25)) * DAY }));
  const calls: Row[] = [];
  let callId = 1;
  for (const l of lists) {
    const contacts = Array.from({ length: rng.int(120, 320) }, () => rng.pick(phones));
    for (const phone of contacts) {
      const attempts = rng.int(1, 4);
      const caller = rng.pick(callers);
      const unknownCaller = rng.chance(0.03);
      for (let a = 0; a < attempts; a++) {
        let t = l.start + rng.next() * l.len;
        if (t > now) continue;
        const d = new Date(t);
        d.setUTCHours(7 + rng.int(0, 10), rng.int(0, 59), rng.int(0, 59));
        t = d.getTime();
        if (t > now) continue;
        const outcome = rng.weighted([["connected", 22], ["meeting booked", 4], ["no answer", 48], ["voicemail", 20], ["busy", 6]] as const);
        const conn = outcome === "connected" || outcome === "meeting booked";
        calls.push({
          id: `call-${callId++}`,
          createdat: tsStr(t),
          startedat: tsStr(t + 3000),
          direction: rng.chance(0.96) ? "outbound" : "inbound",
          status: rng.weighted([["completed", 90], ["canceled", 4], ["queued", 1], ["failed", 5]] as const),
          outcome,
          sequence_id: l.name,
          phone,
          contact_id: null,
          caller_phone: unknownCaller ? "+33100000099" : caller.phone,
          duration: conn ? rng.int(40, 900) : rng.int(0, 35),
        });
        if (conn) break;
      }
    }
  }
  await insert(pg, "obj_calls", calls);

  /* Dépenses publicitaires : une ligne par jour et par publicité active. */
  const CAMPAIGNS: { platform: string; id: string; name: string; from: number; to: number; daily: number; cpm: number; ctr: number }[] = [];
  for (let i = 1; i <= 4; i++) CAMPAIGNS.push({ platform: "meta_ads", id: `meta-campagne-${i}`, name: `Meta · Campagne ${i}`, from: today - (380 - i * 70) * DAY, to: today - Math.max(0, 200 - i * 70) * DAY, daily: 60 + i * 25, cpm: 9, ctr: 0.012 });
  for (let i = 1; i <= 3; i++) CAMPAIGNS.push({ platform: "google_ads", id: `google-campagne-${i}`, name: `Google · Recherche ${i}`, from: today - (360 - i * 90) * DAY, to: today, daily: 45 + i * 15, cpm: 30, ctr: 0.05 });
  for (let i = 1; i <= 2; i++) CAMPAIGNS.push({ platform: "linkedin", id: `linkedin-campagne-${i}`, name: `LinkedIn · Audience ${i}`, from: today - (300 - i * 100) * DAY, to: today - (i === 1 ? 60 : 0) * DAY, daily: 70, cpm: 45, ctr: 0.006 });
  const spend: Row[] = [];
  for (const c of CAMPAIGNS) {
    for (let t = c.from; t <= c.to && t < today; t += DAY) {
      for (let ad = 1; ad <= 2; ad++) {
        const eur = Math.round(c.daily * (0.6 + rng.next() * 0.8) * 50) / 100;
        const impressions = Math.round((eur / c.cpm) * 1000);
        spend.push({
          platform: c.platform, date: dayStr(t), account_id: `${c.platform}-compte`, account_name: "Compte publicitaire démo",
          campaign_id: c.id, campaign_name: c.name, adset_id: `${c.id}-ensemble`, adset_name: `${c.name} · Ensemble`,
          ad_id: `${c.id}-pub-${ad}`, ad_name: `Visuel ${ad}`, spend_eur: eur, currency_original: "EUR", spend_original: eur,
          impressions, clicks: Math.round(impressions * c.ctr * (0.7 + rng.next() * 0.6)), platform_leads: rng.int(0, 4),
          synced_at: new Date(today).toISOString(),
        });
      }
    }
  }
  await insert(pg, "obj_ad_spend_daily", spend);

  /* Journal des erreurs des workflows (60 derniers jours). */
  const SYSTEMS: { system: string; codes: [string, string, string][]; entity: string; wf: string }[] = [
    { system: "hub_attio", entity: "account", wf: "Synchro plateforme → CRM", codes: [["error", "ATTIO_422", "Valeur refusée par le CRM : champ « téléphone » au mauvais format."], ["warning", "MISSING_EMAIL", "Compte sans adresse email, rattachement impossible."], ["critical", "WORKFLOW_INACTIVE", "Le sous-workflow n'est plus actif."]] },
    { system: "etl", entity: "person", wf: "ETL CRM → PostgreSQL", codes: [["error", "UPSERT_FAILED", "Écriture refusée : clé en double."], ["warning", "SLOW_SYNC", "Synchronisation plus longue que d'habitude (> 10 min)."]] },
    { system: "attio", entity: "person", wf: "Enrichissement des fiches", codes: [["error", "RATE_LIMIT", "Quota d'API atteint, nouvel essai dans 60 s."], ["warning", "DUPLICATE_PERSON", "Deux fiches pour la même adresse email."]] },
    { system: "brevo", entity: "person", wf: "Emails de relance", codes: [["error", "HARD_BOUNCE", "Adresse invalide, email non délivré."], ["info", "SENT", "Campagne envoyée."]] },
    { system: "sonic", entity: "person", wf: "Import des appels", codes: [["warning", "UNKNOWN_CALLER", "Numéro appelant non rattaché à un conseiller."]] },
    { system: "ads_meta", entity: "campaign", wf: "Export des dépenses pub", codes: [["error", "TOKEN_EXPIRED", "Jeton de la régie expiré."]] },
  ];
  const logs: Row[] = [];
  const ids = [...people.map((p) => p.record_id), ...accounts.map((a) => a.record_id as string)];
  for (const s of SYSTEMS) {
    for (const [level, code, message] of s.codes) {
      const issues = level === "critical" ? 2 : rng.int(3, 14);
      for (let k = 0; k < issues; k++) {
        const entity = rng.pick(ids);
        const firstDay = today - rng.int(0, 60) * DAY;
        const days = rng.int(1, 5);
        for (let d = 0; d < days; d++) {
          const day = firstDay + d * rng.int(1, 4) * DAY;
          if (day > now) break;
          const seen = Math.min(now - 60_000, day + rng.int(1, 22) * 3600_000);
          logs.push({
            log_day: dayStr(day), first_seen_at: new Date(seen - 3600_000).toISOString(), last_seen_at: new Date(seen).toISOString(),
            created_at: new Date(seen).toISOString(), system: s.system, level, code, message,
            details: { workflow_id: "demo", entity }, entity_type: s.entity, entity_id: entity, source_workflow: s.wf,
            execution_id: String(rng.int(10000, 99999)), occurrences: level === "warning" ? rng.int(1, 6) : 1,
          });
        }
      }
    }
  }
  await insert(pg, "error_logs", logs);

  /* Miroir de la plateforme (segments conseillers, utilisateurs, comptes). */
  const segments = experts.map((m, i) => ({ id: i + 1, name: `Conseiller - ${m.first}`, synced_at: new Date(now - 2 * 3600_000).toISOString() }));
  segments.push({ id: 99, name: "Newsletter", synced_at: segments[0].synced_at });
  await insert(pg, "hub_segments", segments);
  const personById = new Map(people.map((p) => [p.record_id, p]));
  const vusers: Row[] = [];
  const vaccounts: Row[] = [];
  const accById = new Map(accounts.map((a) => [a.record_id as string, a]));
  for (const pv of profiles) {
    if (pv.hub_id == null) continue;
    const p = personById.get(pv.person as string);
    const segIdx = experts.findIndex((m) => m.id === p?.expert);
    const seg = segIdx >= 0 && rng.chance(0.93) ? [segIdx + 1] : rng.chance(0.05) ? [rng.int(1, experts.length)] : [];
    const accIds = String(pv.hub_accounts_many).replace(/[{}]/g, "").split(",").filter(Boolean);
    const active = rng.chance(0.985);
    vusers.push({ id: pv.hub_id, email: p?.email_address ?? null, first_name: p?.first_name ?? null, last_name: p?.last_name ?? null, active, segment_ids: `{${seg.join(",")}}`, synced_at: segments[0].synced_at });
    for (const id of accIds) {
      const a = accById.get(id);
      if (a && rng.chance(0.995)) vaccounts.push({ id: a.hub_id, user_id: pv.hub_id, label: a.hub_name, type: "INDIVIDUAL", kyc_status: a.type_7, synced_at: segments[0].synced_at });
    }
  }
  await insert(pg, "hub_users", vusers);
  await insert(pg, "hub_accounts", vaccounts);
}
