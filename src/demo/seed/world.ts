/**
 * Démo : génération du jeu de données fictif (aucune donnée réelle).
 * Tout est tiré d'un générateur pseudo-aléatoire à graine fixe et daté par rapport à aujourd'hui, pour que les
 * tableaux de bord paraissent toujours « vivants ». Changer le jeu de données = modifier ce fichier (ou ajouter un
 * autre « secteur » dans ./sector.ts).
 */
import { SECTOR, type Sector } from "./sector";

/* ───────────────────────── Aléatoire reproductible ───────────────────────── */

export class Rng {
  private s: number;
  constructor(seed: number) {
    this.s = seed >>> 0;
  }
  next(): number {
    // mulberry32
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  chance(p: number) {
    return this.next() < p;
  }
  int(min: number, max: number) {
    return Math.floor(min + this.next() * (max - min + 1));
  }
  pick<T>(a: readonly T[]): T {
    return a[Math.floor(this.next() * a.length)];
  }
  weighted<T>(items: readonly (readonly [T, number])[]): T {
    const total = items.reduce((s, [, w]) => s + w, 0);
    let r = this.next() * total;
    for (const [v, w] of items) {
      r -= w;
      if (r <= 0) return v;
    }
    return items[items.length - 1][0];
  }
  /** Délai exponentiel (moyenne `mean`), en jours fractionnaires. */
  exp(mean: number) {
    return -Math.log(1 - this.next()) * mean;
  }
  uuid() {
    const h = () => Math.floor(this.next() * 0x10000).toString(16).padStart(4, "0");
    return `${h()}${h()}-${h()}-4${h().slice(1)}-${(8 + Math.floor(this.next() * 4)).toString(16)}${h().slice(1)}-${h()}${h()}${h()}`;
  }
}

/* ───────────────────────── Dates ───────────────────────── */

const DAY = 86_400_000;

/** Aujourd'hui (date de Paris) à minuit, en millisecondes UTC. */
export function parisToday(): number {
  const s = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());
  return Date.parse(`${s}T00:00:00Z`);
}

export const dayStr = (t: number) => new Date(t).toISOString().slice(0, 10);
export const tsStr = (t: number) => new Date(t).toISOString().slice(0, 19).replace("T", " ");

/* ───────────────────────── Le monde ───────────────────────── */

export type Member = { id: string; first: string; last: string; email: string; phone: string; weight: number; userRole: "founder" | "admin" | "member" };
export type Operation = { id: string; name: string; status: string; target: number; launch: number; subOpen: number; subEnd: number; created: number; kind: "privee" | "publique" };
export type Person = Record<string, unknown> & { record_id: string; created: number; expert: string | null };
export type World = ReturnType<typeof buildWorld>;

const FIRST = ["Camille", "Léa", "Hugo", "Chloé", "Nathan", "Inès", "Lucas", "Manon", "Louis", "Emma", "Jules", "Sarah", "Gabriel", "Jade", "Arthur", "Louise", "Raphaël", "Alice", "Adam", "Lina", "Paul", "Rose", "Victor", "Anna", "Tom", "Zoé", "Théo", "Clara", "Noah", "Eva", "Maxime", "Juliette", "Antoine", "Margaux", "Thomas", "Pauline", "Julien", "Claire", "Nicolas", "Marion", "Romain", "Lucie", "Mathieu", "Elise", "Benoît", "Agathe", "Simon", "Laura", "Bastien", "Céline"];
const LAST = ["Martin", "Bernard", "Thomas", "Petit", "Robert", "Richard", "Durand", "Dubois", "Moreau", "Laurent", "Simon", "Michel", "Lefèvre", "Leroy", "Roux", "David", "Bertrand", "Morel", "Fournier", "Girard", "Bonnet", "Dupont", "Lambert", "Fontaine", "Rousseau", "Vincent", "Muller", "Faure", "André", "Mercier", "Blanc", "Guérin", "Boyer", "Garnier", "Chevalier", "François", "Legrand", "Gauthier", "Garcia", "Perrin", "Robin", "Clément", "Morin", "Nicolas", "Henry", "Roussel", "Mathieu", "Gautier", "Masson", "Marchand"];

const strip = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]/g, "");

export function buildWorld(sector: Sector = SECTOR) {
  const rng = new Rng(20261126);
  const today = parisToday();
  const now = Date.now();
  const DAYS = 540;
  const start = today - DAYS * DAY;
  const clamp = (t: number | null) => (t != null && t <= now ? t : null);

  /* Équipe (utilisateurs CRM = conseillers). Le premier est la personne connectée dans la démo. */
  const TEAM: [string, string, number, Member["userRole"]][] = [
    ["Camille", "Durand", 1.2, "founder"],
    ["Léa", "Martin", 1.4, "admin"],
    ["Hugo", "Bernard", 1.1, "member"],
    ["Chloé", "Petit", 1.0, "member"],
    ["Nathan", "Moreau", 0.8, "member"],
    ["Inès", "Laurent", 0.7, "member"],
    ["Lucas", "Girard", 0, "admin"],
  ];
  const members: Member[] = TEAM.map(([first, last, weight, userRole], i) => ({
    id: rng.uuid(),
    first,
    last,
    email: `${strip(first)}@${sector.domain}`,
    phone: `+3310000000${i}`,
    weight,
    userRole,
  }));
  const experts = members.filter((m) => m.weight > 0);

  /* Opérations : lancées à intervalles réguliers, deux encore ouvertes, une à venir. */
  const LAUNCHES = [520, 465, 410, 355, 300, 245, 190, 135, 80, 38, 10, -21];
  const TARGETS = [600_000, 800_000, 1_200_000, 500_000, 1_500_000, 900_000, 2_000_000, 1_100_000, 1_600_000, 1_800_000, 1_200_000, 1_000_000];
  const operations: Operation[] = LAUNCHES.map((ago, i) => {
    const launch = today - ago * DAY;
    const subOpen = launch + 14 * DAY;
    const subEnd = subOpen + 35 * DAY;
    const status = launch > today ? "BEFORE_LAUNCH" : today < subOpen ? "PRE_SUBSCRIPTION_OPENED" : today <= subEnd ? "SUBSCRIPTION_OPEN" : "SUBSCRIPTION_ENDED";
    return {
      id: rng.uuid(),
      name: sector.operationName(i),
      status,
      target: TARGETS[i],
      launch,
      subOpen,
      subEnd,
      created: launch - 30 * DAY,
      kind: i % 3 === 1 ? "publique" : "privee",
    };
  });

  /* Canaux d'acquisition : poids, qualité (multiplie les taux de conversion) et champs posés sur la fiche. */
  type Channel = { key: string; weight: number; quality: number; fields: () => Record<string, string | null> };
  const campaign = (prefix: string, n: number) => `${prefix}-${rng.int(1, n)}`;
  const CHANNELS: Channel[] = [
    { key: "meta", weight: 24, quality: 0.75, fields: () => ({ utm_source: "meta", utm_medium: "paid_social", utm_campaign: campaign("meta-campagne", 4), utm_content: `visuel-${rng.int(1, 6)}`, source_trackee_l1: "Ads", source_trackee_l2: "Ads / Meta", lead_channel: "Paid" }) },
    { key: "google", weight: 12, quality: 0.9, fields: () => ({ utm_source: "google", utm_medium: "cpc", utm_campaign: campaign("google-campagne", 3), utm_content: null, source_trackee_l1: "Ads", source_trackee_l2: "Ads / Google", lead_channel: "Paid" }) },
    { key: "linkedin_ads", weight: 6, quality: 1.0, fields: () => ({ utm_source: "linkedin", utm_medium: "paid", utm_campaign: campaign("linkedin-campagne", 2), utm_content: null, source_trackee_l1: "Ads", source_trackee_l2: "Ads / LinkedIn", lead_channel: "Paid" }) },
    { key: "linkedin_orga", weight: 9, quality: 1.1, fields: () => ({ utm_source: "linkedin", utm_medium: "social", utm_campaign: rng.chance(0.5) ? "post-organique" : null, utm_content: null, source_trackee_l1: "Social", source_trackee_l2: "Social / LinkedIn (organique)", lead_channel: "Organic" }) },
    { key: "partner_a", weight: 6, quality: 1.2, fields: () => ({ utm_source: "partenaire", utm_medium: "newsletter", utm_campaign: `partenaire-a-${rng.int(1, 5)}`, utm_content: null, source_trackee_l1: "Apporteurs / Partenariats", source_trackee_l2: "Partenaire A", lead_channel: "Partner" }) },
    { key: "partner_b", weight: 5, quality: 1.0, fields: () => ({ utm_source: "partenaire", utm_medium: "newsletter", utm_campaign: `partenaire-b-${rng.int(1, 4)}`, utm_content: null, source_trackee_l1: "Apporteurs / Partenariats", source_trackee_l2: "NL tierce / Partenaire B", lead_channel: "Partner" }) },
    { key: "outbound", weight: 10, quality: 0.8, fields: () => ({ utm_source: rng.chance(0.4) ? "outbound" : null, utm_medium: null, utm_campaign: null, utm_content: null, source_trackee_l1: "Outbound", source_trackee_l2: rng.pick(["Outbound / Appels", "Outbound / Emails"]), lead_channel: "Outbound" }) },
    { key: "referral", weight: 12, quality: 1.5, fields: () => ({ utm_source: rng.chance(0.3) ? "parrainage" : null, utm_medium: null, utm_campaign: null, utm_content: null, source_trackee_l1: "Bouche-à-oreille", source_trackee_l2: rng.chance(0.5) ? "Parrainage client" : null, lead_channel: "Referral" }) },
    { key: "newsletter", weight: 8, quality: 1.1, fields: () => ({ utm_source: "newsletter", utm_medium: "email", utm_campaign: `newsletter-${rng.int(1, 12)}`, utm_content: null, source_trackee_l1: "Newsletter maison", source_trackee_l2: null, lead_channel: "Owned" }) },
    { key: "other", weight: 8, quality: 0.7, fields: () => ({ utm_source: rng.chance(0.3) ? rng.pick(["webinar", "salon", "podcast"]) : null, utm_medium: null, utm_campaign: null, utm_content: null, source_trackee_l1: rng.chance(0.4) ? "À définir" : null, source_trackee_l2: null, lead_channel: null }) },
  ];

  /* Leads : volume en croissance, pics autour des lancements d'opération. */
  const N = 3600;
  const density = (t: number) => {
    const age = (t - start) / (DAYS * DAY);
    let d = 0.45 + age;
    for (const o of operations) {
      const x = (t - o.launch) / DAY;
      if (x > -10 && x < 30) d += 0.9 * Math.exp(-((x - 5) ** 2) / 120);
    }
    const dow = new Date(t).getUTCDay();
    if (dow === 0 || dow === 6) d *= 0.55;
    return d;
  };
  const people: Person[] = [];
  const profiles: Record<string, unknown>[] = [];
  const accounts: Record<string, unknown>[] = [];
  const investments: Record<string, unknown>[] = [];
  let hubProfileId = 1000;
  let hubAccountId = 5000;

  for (let n = 0; n < N; ) {
    const t = start + rng.next() * (now - start);
    if (rng.next() * 3.2 > density(t)) continue;
    n++;
    const ch = rng.weighted(CHANNELS.map((c) => [c, c.weight] as const));
    const first = rng.pick(FIRST);
    const last = rng.pick(LAST);
    const expert = rng.chance(0.88) ? rng.weighted(experts.map((m) => [m, m.weight] as const)) : null;
    const assigned = expert && rng.chance(0.8) ? expert : rng.chance(0.6) ? rng.pick(experts) : null;
    const q = ch.quality;
    const created = Math.floor(t / 1000) * 1000;
    const id = rng.uuid();

    // Parcours
    const r0 = rng.chance(Math.min(0.95, 0.5 * q)) ? clamp(created + rng.exp(3) * DAY) : null;
    const r1 = r0 && rng.chance(0.62) ? clamp(r0 + (0.5 + rng.exp(6)) * DAY) : null;
    const opens = r1 ? rng.chance(Math.min(0.95, 0.6 * q)) : rng.chance(0.06 * q);
    const opened = opens ? clamp((r1 ?? created) + (0.3 + rng.exp(8)) * DAY) : null;
    const lost = !opened && rng.chance(0.14) ? rng.pick(["Pas le bon moment", "Ticket trop élevé", "Ne répond plus", "Préfère un autre placement", "Hors cible"]) : null;

    let profileId: string | null = null;
    let investedOps = 0;
    if (opened) {
      profileId = rng.uuid();
      const vid = hubProfileId++;
      const nbAcc = rng.chance(0.13) ? 2 : 1;
      const accIds: string[] = [];
      let firstInvestOp: string | null = null;
      let firstInvestTs: number | null = null;
      for (let k = 0; k < nbAcc; k++) {
        const accId = rng.uuid();
        accIds.push(accId);
        const accOpened = k === 0 ? opened : clamp(opened + rng.exp(20) * DAY) ?? opened;
        const completes = rng.chance(0.82);
        const completed = completes ? clamp(accOpened + (0.05 + rng.exp(2.5)) * DAY) : null;
        let type7 = completed ? "COMPLETED" : rng.pick(["TO_COMPLETE", "IN_COMPLETION"]);
        let validated: number | null = null;
        let refused: number | null = null;
        let recompleted: number | null = null;
        if (completed) {
          const decision = completed + (0.1 + rng.exp(1.6)) * DAY;
          if (decision <= now) {
            const r = rng.next();
            if (r < 0.84) {
              type7 = "VALIDATED";
              validated = decision;
            } else if (r < 0.94) {
              type7 = "REFUSED";
              refused = decision;
            } else {
              type7 = "IN_COMPLETION";
              refused = decision;
              if (rng.chance(0.6)) {
                recompleted = clamp(decision + rng.exp(5) * DAY);
                if (recompleted) {
                  const v2 = clamp(recompleted + rng.exp(1.5) * DAY);
                  type7 = v2 ? "VALIDATED" : "COMPLETED";
                  validated = v2;
                }
              }
            }
          }
        }
        accounts.push({
          record_id: accId,
          hub_id: hubAccountId++,
          hub_name: k === 0 ? `${first} ${last}` : `${sector.companyPrefix} ${last.toUpperCase()}`,
          type_7: type7,
          account_creation_date: dayStr(accOpened),
          kyc_first_completion_ts: completed ? tsStr(completed) : null,
          kyc_first_validation_ts: validated ? tsStr(validated) : null,
          kyc_first_refusal_ts: refused ? tsStr(refused) : null,
          kyc_last_completion_ts: recompleted ? tsStr(recompleted) : completed ? tsStr(completed) : null,
          hors_agrement: rng.chance(0.035),
          created_at: tsStr(accOpened),
          is_deleted: rng.chance(0.005),
        });

        // Souscriptions : sur les opérations ouvertes après la validation du KYC (ou en pré-souscription)
        if (validated || (completed && rng.chance(0.3))) {
          const from = validated ?? completed!;
          const candidates = operations.filter((o) => o.subEnd > from - 10 * DAY && o.launch <= now);
          let p = Math.min(0.9, 0.55 * q);
          for (const o of candidates) {
            if (!rng.chance(p)) {
              p *= 0.7;
              continue;
            }
            p = 0.35;
            const intent = Math.max(o.launch, from - 5 * DAY) + rng.next() * Math.max(DAY, o.subEnd - Math.max(o.launch, from - 5 * DAY)) * 0.8;
            if (intent > now) continue;
            const amount = Math.max(1000, Math.round((Math.exp(Math.log(9000) + 0.85 * gauss(rng))) / 500) * 500);
            const sign = rng.chance(0.88) ? clamp(Math.max(intent, o.subOpen) + rng.exp(3) * DAY) : null;
            const emitted = sign && rng.chance(0.93) ? clamp(sign + rng.exp(2.2) * DAY) : null;
            const paid = emitted && rng.chance(0.95) ? clamp(emitted + (0.5 + rng.exp(1.5)) * DAY) : null;
            const valid = paid && o.status === "SUBSCRIPTION_ENDED" ? clamp(o.subEnd + (3 + rng.exp(6)) * DAY) : null;
            if (o.status === "SUBSCRIPTION_ENDED" && !paid && rng.chance(0.7)) continue; // abandons nettoyés après la clôture
            const status = paid ? "SignedAndPaid" : sign ? "PendingPayment" : "PendingSignature";
            investments.push({
              record_id: rng.uuid(),
              account: accId,
              operation: o.id,
              intent_amount: amount,
              intent_date: dayStr(intent),
              signature_date: sign ? dayStr(sign) : null,
              paiement_emis: emitted ? dayStr(emitted) : null,
              payment_date: paid ? dayStr(paid) : null,
              validation_date: valid ? dayStr(valid) : null,
              status,
              advisor_1: expert && rng.chance(0.93) ? expert.id : rng.chance(0.5) ? rng.pick(experts).id : null,
              created_at: tsStr(intent),
              last_update: tsStr(Math.min(now, (valid ?? paid ?? emitted ?? sign ?? intent) + 3600_000)),
              is_deleted: rng.chance(0.01),
            });
            if (paid) {
              investedOps++;
              if (!firstInvestTs || paid < firstInvestTs) {
                firstInvestTs = paid;
                firstInvestOp = o.id;
              }
            }
          }
        }
      }
      profiles.push({
        record_id: profileId,
        person: id,
        hub_id: vid,
        hub_name_5: `${first} ${last}`,
        hub_persona: "INVESTOR",
        hub_accounts_many: `{${accIds.join(",")}}`,
        hub_signup_date: rng.chance(0.92) ? dayStr(opened - rng.exp(0.5) * DAY) : null,
        first_investment_operation: firstInvestOp,
        first_investment_ts: firstInvestTs ? tsStr(firstInvestTs) : null,
        input_date_r1_8: r1 ? dayStr(r1) : null,
        input_lost_reason: null,
        created_at: tsStr(opened),
        is_deleted: false,
      });
    }

    const stage = investedOps >= 2 ? "Repeater" : investedOps === 1 ? "Client" : opened ? "Onboarding" : r1 ? "Qualified" : r0 ? "Contacted" : "New lead";
    const fields = ch.fields();
    const phone = rng.chance(0.86) ? `+336${String(rng.int(10_000_000, 99_999_999))}` : null;
    const planned = !investedOps && rng.chance(0.16) ? dayStr(today + rng.int(0, 20) * DAY) : !investedOps && rng.chance(0.08) ? dayStr(today - rng.int(1, 60) * DAY) : null;
    const lostProfile = lost && profileId;
    people.push({
      record_id: id,
      created,
      expert: expert?.id ?? null,
      full_name: `${first} ${last}`,
      first_name: first,
      last_name: last,
      email_address: `${strip(first)}.${strip(last)}${rng.int(1, 999)}@${rng.pick(["example.org", "example.net", "example.com"])}`,
      phone_number: phone,
      phone_numbers: phone ? `{${phone}}` : "{}",
      created_at: tsStr(created),
      person_type: rng.chance(0.96) ? "Investor" : rng.pick(["Partner", "Prospect partenaire"]),
      lifecycle_stage: stage,
      advisor: expert?.id ?? null,
      assigned_to: assigned?.id ?? null,
      ...fields,
      source_declaree_l1: rng.chance(0.4) ? rng.pick(["Réseaux sociaux", "Recherche Google", "Un proche", "Newsletter", "Presse"]) : null,
      source_declaree_l2: null,
      lead_source: rng.chance(0.5) ? rng.pick(["Formulaire site", "Inscription plateforme", "Import salon", "Appel entrant"]) : null,
      lead_support: rng.chance(0.3) ? rng.pick(["Webinar", "Guide PDF", "Simulateur"]) : null,
      utm_term: null,
      next_interaction: planned,
      profile_hub: profileId,
      isin_hub_8: !!opened,
      input_date_r0: r0 ? dayStr(r0) : null,
      input_date_r1_8: r1 ? dayStr(r1) : null,
      is_deleted: rng.chance(0.008),
      _lost: lostProfile ? null : lost,
    });
    if (lost && !profileId) {
      // Les leads perdus sans compte gardent leur raison sur un profil vide (comme dans le CRM)
    }
  }

  // Raison de perte : posée sur le profil quand il existe, sinon sur un profil « vide » rattaché à la fiche
  for (const p of people) {
    const lost = p._lost as string | null;
    delete p._lost;
    if (!lost) continue;
    if (!p.profile_hub) {
      const pid = rng.uuid();
      p.profile_hub = pid;
      profiles.push({ record_id: pid, person: p.record_id, hub_id: null, hub_name_5: p.full_name, hub_persona: null, hub_accounts_many: "{}", hub_signup_date: null, first_investment_operation: null, first_investment_ts: null, input_date_r1_8: p.input_date_r1_8, input_lost_reason: lost, created_at: p.created_at, is_deleted: false });
    }
  }

  return { rng, today, now, start, members, experts, operations, people, profiles, accounts, investments, sector };
}

function gauss(rng: Rng) {
  return Math.sqrt(-2 * Math.log(1 - rng.next())) * Math.cos(2 * Math.PI * rng.next());
}

export { DAY };
