/**
 * Démo : contenu des tables de l'application (utilisateurs, tâches, tickets, médias, commissions…), fictif.
 */
import type { PGlite } from "@electric-sql/pglite";
import { insert } from "./index";
import { DAY, dayStr, type World } from "./world";

export async function seedApp(pg: PGlite, w: World) {
  const { rng, members, experts, operations, today, now } = w;
  const iso = (t: number) => new Date(t).toISOString();

  /* Utilisateurs de l'intranet : l'équipe + un invité. users.id = id de l'utilisateur CRM, pour s'y retrouver. */
  const users = members.map((m, i) => ({
    id: m.id,
    email: m.email,
    name: `${m.first} ${m.last}`,
    role: "member",
    totp_enabled: true,
    disabled: false,
    is_admin: m.userRole !== "member",
    is_founder: m.userRole === "founder",
    created_at: iso(today - (400 - i * 20) * DAY),
    last_login_at: iso(now - rng.int(1, 72) * 3600_000),
  }));
  users.push({ id: rng.uuid(), email: "invite.partenaire@example.com", name: "Invité partenaire", role: "guest", totp_enabled: true, disabled: false, is_admin: false, is_founder: false, created_at: iso(today - 10 * DAY), last_login_at: iso(now - 30 * 3600_000) });
  await insert(pg, "users", users);
  const me = members[0];
  await insert(pg, "guest_access", [
    { email: "invite.partenaire@example.com", note: "Partenaire de distribution (accès lecture)", invited_by: me.id, expires_at: iso(today + 45 * DAY), created_at: iso(today - 10 * DAY) },
    { email: "ancien.consultant@example.com", note: "Mission terminée", invited_by: me.id, expires_at: null, revoked_at: iso(today - 30 * DAY), created_at: iso(today - 120 * DAY) },
  ]);

  /* Listes d'options. */
  const lists: Record<string, string[]> = {
    link_type: ["Deck", "Note d'information", "Kbis", "Statuts", "Contrat"],
    task_who: ["Ops", "Sales", "Juridique", "Marketing", "Direction"],
    task_tool: ["CRM", "Plateforme", "Emailing", "Drive", "Messagerie"],
    media_speaker: members.slice(0, 3).map((m) => `${m.first} ${m.last}`),
    approved_country: ["Allemagne", "Autriche", "Belgique", "Espagne", "France", "Irlande", "Italie", "Luxembourg", "Pays-Bas", "Portugal", "Suisse"],
    doc_type: ["procédure", "référence", "modèle"],
    doc_status: ["à jour", "incomplète", "à revoir", "à écrire"],
    doc_priority: ["P1", "P2", "P3"],
    doc_video: ["faite", "prévue", "à tourner", "pas utile"],
  };
  await insert(pg, "list_options", Object.entries(lists).flatMap(([list, labels]) => labels.map((label, position) => ({ list, label, position }))));

  /* Standard des tâches d'une opération (une phase = l'étape qui mène au jalon de même index). */
  const TASKS: [number, string, string[], string[], string][] = [
    [0, "Valider la note d'information et le deck", ["Juridique", "Direction"], ["Drive"], "both"],
    [0, "Paramétrer l'opération sur la plateforme", ["Ops"], ["Plateforme"], "both"],
    [0, "Préparer la campagne d'annonce", ["Marketing"], ["Emailing", "CRM"], "both"],
    [0, "Former l'équipe commerciale (kit de vente)", ["Sales", "Direction"], ["Drive"], "both"],
    [1, "Envoyer l'annonce à la base", ["Marketing"], ["Emailing"], "both"],
    [1, "Relancer les investisseurs récurrents", ["Sales"], ["CRM"], "privee"],
    [1, "Publier l'opération sur le site", ["Marketing"], ["Plateforme"], "publique"],
    [2, "Ouvrir les signatures", ["Ops"], ["Plateforme"], "both"],
    [2, "Point quotidien sur la collecte", ["Sales", "Direction"], ["CRM"], "both"],
    [2, "Traiter les KYC en attente sous 48 h", ["Ops"], ["Plateforme"], "both"],
    [3, "Relancer les paiements non émis", ["Sales"], ["CRM", "Emailing"], "both"],
    [3, "Rapprocher les virements reçus", ["Ops"], ["Plateforme"], "both"],
    [4, "Transmettre les bulletins à la société", ["Juridique"], ["Drive"], "both"],
    [4, "Suivre la tenue de l'assemblée", ["Juridique", "Direction"], ["Drive"], "both"],
    [5, "Valider les souscriptions sur la plateforme", ["Ops"], ["Plateforme"], "both"],
    [5, "Informer les investisseurs de la clôture", ["Marketing"], ["Emailing"], "both"],
    [6, "Générer les attestations de propriété", ["Ops"], ["Plateforme"], "both"],
    [6, "Envoyer le bilan de l'opération à l'équipe", ["Direction"], ["Messagerie"], "both"],
  ];
  const tasks = TASKS.map(([phase, action, who, tool, audience], i) => ({ id: `t${String(i + 1).padStart(2, "0")}`, phase, position: i, action, who: `{${who.map((x) => `"${x}"`).join(",")}}`, tool: `{${tool.map((x) => `"${x}"`).join(",")}}`, audience }));
  await insert(pg, "operation_tasks", tasks);

  /* Planning des opérations (dates prévues ; les dates réalisées sont surtout déduites des souscriptions). */
  const plans = operations.map((o) => {
    const ended = o.status === "SUBSCRIPTION_ENDED";
    return {
      operation_id: o.id,
      kind: o.kind,
      investor_limit: o.kind === "publique" ? null : 150,
      presub_open_at: dayStr(o.launch),
      sub_open_at: dayStr(o.subOpen),
      alloc_signed_at: dayStr(o.subOpen + 20 * DAY),
      alloc_paid_at: dayStr(o.subOpen + 28 * DAY),
      capital_increase_at: dayStr(o.subEnd + 7 * DAY),
      validation_at: dayStr(o.subEnd + 12 * DAY),
      certificates_at: dayStr(o.subEnd + 25 * DAY),
      capital_increase_done_at: ended && o.subEnd + 9 * DAY < now ? dayStr(o.subEnd + 9 * DAY) : null,
      certificates_done_at: ended && o.subEnd + 30 * DAY < now ? dayStr(o.subEnd + 30 * DAY) : null,
      updated_by: me.id,
    };
  });
  await insert(pg, "operation_plans", plans);
  const checks: Record<string, unknown>[] = [];
  for (const o of operations) {
    if (o.status === "BEFORE_LAUNCH") {
      for (const t of tasks.filter((t) => t.phase === 0).slice(0, 2)) checks.push({ operation_id: o.id, task_id: t.id, done_by: me.id });
      continue;
    }
    const phaseNow = o.status === "SUBSCRIPTION_ENDED" ? 7 : o.status === "SUBSCRIPTION_OPEN" ? 2 : 1;
    for (const t of tasks) if (t.phase < phaseNow || (t.phase === phaseNow && rng.chance(0.5))) checks.push({ operation_id: o.id, task_id: t.id, done_by: rng.pick(members).id });
  }
  await insert(pg, "operation_task_checks", checks);

  /* Liens des documents. */
  const links: Record<string, unknown>[] = [];
  for (const o of operations) {
    const slug = o.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    links.push({ operation_id: o.id, type: "Deck", url: `https://example.com/documents/${slug}/deck`, downloadable: false });
    links.push({ operation_id: o.id, type: "Note d'information", url: `https://example.com/documents/${slug}/note`, downloadable: true });
    if (rng.chance(0.6)) links.push({ operation_id: o.id, type: "Statuts", url: `https://example.com/documents/${slug}/statuts`, downloadable: true });
  }
  links.push({ operation_id: null, type: "Contrat", url: "https://example.com/documents/maison/contrat-type", downloadable: true, note: "Modèle à jour" });
  links.push({ operation_id: null, type: "Kbis", url: "https://example.com/documents/maison/kbis", downloadable: true });
  await insert(pg, "operation_links", links, ["operation_id", "type", "url", "downloadable", "note"]);

  /* Ticketing : questions internes. */
  const emails = members.map((m) => m.email);
  const TICKETS: [string, string | null, number][] = [
    ["Peut-on souscrire via une holding créée il y a moins de 3 mois ?", "Oui, avec un Kbis de moins de 3 mois et les statuts certifiés conformes. Le bilan n'est pas demandé la première année.", 1],
    ["Quel est le ticket minimum sur la prochaine opération ?", "1 000 € pour tout le monde, sans frais d'entrée.", 2],
    ["Un investisseur demande s'il peut revendre ses parts avant la sortie.", "Pas de marché secondaire organisé : la cession reste possible de gré à gré, avec l'accord de la société.", 2],
    ["Le simulateur affiche un montant arrondi différent du bulletin, normal ?", null, 1],
    ["Comment traiter un virement reçu sans référence ?", "Le rapprocher par le montant et le nom du titulaire du compte, puis prévenir l'équipe Ops dans le ticket.", 2],
    ["Faut-il relancer les KYC refusés de l'opération précédente ?", null, 3],
    ["Les non-résidents peuvent-ils investir ?", "Oui si le pays de résidence est dans la liste des pays agréés (Ressources › Pays agréés).", 2],
    ["Qui valide les visuels de la campagne d'annonce ?", "Marketing propose, la direction valide dans la journée.", 3],
    ["Peut-on modifier le montant après signature ?", null, 2],
    ["Quel délai annoncer pour les attestations ?", "Environ 4 semaines après la clôture des souscriptions.", 3],
  ];
  const tickets = TICKETS.map(([question, answer, priority], i) => {
    const created = now - (i * 4 + rng.int(0, 3)) * DAY - rng.int(0, 20) * 3600_000;
    const asker = rng.pick(emails);
    const answeredBy = answer ? rng.pick(emails.filter((e) => e !== asker)) : null;
    const answered = answer ? Math.min(now, created + rng.int(1, 30) * 3600_000) : null;
    return {
      id: rng.uuid(), kind: "question", question, priority, operation_id: i % 3 === 0 ? operations[operations.length - 3].id : null,
      assignees: `{${rng.pick(emails)}}`, asked_by: asker, answer, answered_by: answeredBy, answered_at: answered ? iso(answered) : null,
      public_answer: !!answer && rng.chance(0.4), created_at: iso(created), updated_at: iso(answered ?? created), activity_at: iso(answered ?? created),
    };
  });
  await insert(pg, "tickets", tickets);

  /* Médias. */
  const speakers = lists.media_speaker;
  const MEDIAS = ["Podcast « Épargne & Avenir »", "Magazine Patrimoine Demain", "Webinar Investir Mieux", "Newsletter Capital Futé", "Chaîne vidéo Finance Claire", "Blog Placements Malins"];
  await insert(pg, "media_appearances", MEDIAS.map((media, i) => ({
    appeared_on: dayStr(today - (i * 35 + 8) * DAY), media, title: rng.pick(["Comment diversifier son épargne en 2026", "Les coulisses d'une levée de fonds", "Investir aux côtés des professionnels", "Ce que regardent les investisseurs avant de signer"]),
    url: `https://example.com/medias/${i + 1}`, speakers: `{"${speakers[i % speakers.length]}"}`, created_by: me.id,
  })));

  /* Journal des actions. */
  const monday = (t: number) => { const d = new Date(t); const k = (d.getUTCDay() + 6) % 7; return t - k * DAY; };
  await insert(pg, "action_log", [
    { kind: "cohort", started_on: dayStr(today - 70 * DAY), title: "Rappel sous 24 h de tous les nouveaux leads", note: "Test sur un mois, puis généralisation.", params: {}, kpis: "{r0,r1}", scope: "from_date", granularity: "week", cohorts: "{}", created_by: me.id },
    { kind: "cohort", started_on: dayStr(today - 35 * DAY), title: "Séquence email de relance KYC", note: null, params: {}, kpis: "{kyc}", scope: "cohorts", granularity: "week", cohorts: `{${[5, 4, 3].map((k) => dayStr(monday(today - k * 7 * DAY))).join(",")}}`, created_by: members[1].id },
    { kind: "errors", started_on: dayStr(today - 20 * DAY), title: "Format des téléphones corrigé dans le formulaire", note: "Les numéros sont maintenant enregistrés au format international.", params: { systems: ["hub_attio"], codes: ["ATTIO_422"] }, kpis: "{}", scope: "cohorts", granularity: "week", cohorts: "{}", created_by: members[6].id },
  ]);

  /* Commissions : un prestataire par conseiller indépendant, factures passées. */
  const prestas = experts.slice(1).map((m, i) => ({ id: rng.uuid(), name: `${m.first} ${m.last}${i % 2 ? " Conseil" : ""}`, member_id: m.id, entity: i % 2 ? "societe" : "micro", vat_rate: i % 2 ? 0.2 : 0, active: true }));
  await insert(pg, "prestataires", prestas);
  const ended = operations.filter((o) => o.status === "SUBSCRIPTION_ENDED");
  const invoices: Record<string, unknown>[] = [];
  let num = 1;
  for (const p of prestas) {
    for (const o of ended.slice(-4)) {
      if (!rng.chance(0.7)) continue;
      const amount = rng.int(8, 40) * 100;
      invoices.push({ prestataire_id: p.id, invoice_number: `F-${String(num++).padStart(4, "0")}`, issued_on: dayStr(Math.min(today, o.subEnd + rng.int(10, 30) * DAY)), kind: "op", operation_id: o.id, amount_ht: amount, vat_rate: p.vat_rate, status: o.subEnd < today - 60 * DAY ? "payee" : "envoyee", created_by: me.id });
    }
    for (let k = 1; k <= 3; k++) invoices.push({ prestataire_id: p.id, invoice_number: `F-${String(num++).padStart(4, "0")}`, issued_on: dayStr(today - k * 30 * DAY), kind: "fixe", operation_id: null, amount_ht: 1500, vat_rate: p.vat_rate, status: k > 1 ? "payee" : "envoyee", created_by: me.id });
  }
  await insert(pg, "commission_invoices", invoices, ["prestataire_id", "invoice_number", "issued_on", "kind", "operation_id", "amount_ht", "vat_rate", "status", "created_by"]);

  /* KYC : consignes et commentaires types. */
  await insert(pg, "kyc_guidelines", [
    { position: 1, title: "Adresses et justificatif de domicile", body: "• Personne physique : la même adresse dans le questionnaire et sur le justificatif.\n• Justificatif de moins de 3 mois (facture d'énergie, avis d'imposition)." },
    { position: 2, title: "Société : Kbis et statuts", body: "• Kbis et statuts certifiés conformes de moins de 3 mois.\n• Vérifier que le signataire est bien le représentant légal." },
    { position: 3, title: "Société : objet social", body: "• L'investissement doit entrer dans l'objet social de la société.\n• En cas de doute, demander un extrait de procès-verbal." },
    { position: 4, title: "Comptes et RIB", body: "• Le RIB doit être au nom du titulaire du compte d'investissement.\n• Pas de compte joint pour une souscription au nom d'une seule personne." },
    { position: 5, title: "Risque LCB-FT", body: "• Patrimoine déclaré faible au regard du montant : demander l'origine des fonds.\n• Documenter la décision dans le commentaire du dossier." },
  ]);
  await insert(pg, "kyc_comments", [
    { position: 1, body: "Le justificatif doit dater de moins de 3 mois.", uses: 42, use_case: "Justificatif de domicile trop ancien" },
    { position: 2, body: "Votre pièce d'identité est expirée, merci d'en déposer une en cours de validité.", uses: 18, use_case: null },
    { position: 3, body: "Il manque les pièces justificatives demandées.", uses: 27, use_case: null },
    { position: 4, body: "Merci d'ajouter un RIB au nom du titulaire du compte.", uses: 31, use_case: "RIB absent ou au nom d'un tiers" },
    { position: 5, body: "Merci de joindre les statuts certifiés conformes de la société.", uses: 9, use_case: "Comptes société" },
  ]);

  /* Liens UTM déjà générés. */
  await insert(pg, "utm_links", [
    { template: "newsletter", destination: "https://example.com/operations", utm_source: "newsletter", utm_medium: "email", utm_campaign: "newsletter-12", url: "https://example.com/operations?utm_source=newsletter&utm_medium=email&utm_campaign=newsletter-12", created_by: me.id, created_at: iso(now - 5 * DAY) },
    { template: "partenaire", destination: "https://example.com/inscription", utm_source: "partenaire", utm_medium: "newsletter", utm_campaign: "partenaire-a-5", url: "https://example.com/inscription?utm_source=partenaire&utm_medium=newsletter&utm_campaign=partenaire-a-5", created_by: members[1].id, created_at: iso(now - 12 * DAY) },
    { template: null, destination: "https://example.com/webinar", utm_source: "linkedin", utm_medium: "social", utm_campaign: "post-organique", utm_content: "webinar-mars", url: "https://example.com/webinar?utm_source=linkedin&utm_medium=social&utm_campaign=post-organique&utm_content=webinar-mars", created_by: me.id, created_at: iso(now - 20 * DAY) },
  ], ["template", "destination", "utm_source", "utm_medium", "utm_campaign", "utm_content", "url", "created_by", "created_at"]);

  /* Saisies manuelles d'une levée en cours. */
  const open = operations.find((o) => o.status === "SUBSCRIPTION_OPEN") ?? operations[0];
  await insert(pg, "levee_entries", [
    { operation_id: open.id, kind: "erreur", account: "Compte 5123", expected_amount: 5000, received_amount: 500, flag: true, note: "Virement de 500 € au lieu de 5 000 €, investisseur prévenu.", created_by: me.id },
    { operation_id: open.id, kind: "partiel", account: "Compte 5410", expected_amount: 20000, received_amount: 10000, flag: false, note: "Deuxième virement annoncé la semaine prochaine.", created_by: members[1].id },
  ], ["operation_id", "kind", "account", "expected_amount", "received_amount", "flag", "note", "created_by"]);
}
