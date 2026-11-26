import {
  bigint,
  boolean,
  customType,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

/* ─────────────────────────────  AUTH  ───────────────────────────── */

export const userRole = pgEnum("user_role", ["founder", "admin", "member", "guest"]);

/** Toute personne qui s'est connectée au moins une fois. */
export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name"),
  role: userRole("role").notNull().default("member"),
  /** Secret TOTP chiffré (AES-256-GCM), jamais en clair. */
  totpSecretEnc: text("totp_secret_enc"),
  totpEnabled: boolean("totp_enabled").notNull().default(false),
  /** Dernier pas de temps TOTP accepté : empêche de rejouer un même code. */
  totpLastStep: bigint("totp_last_step", { mode: "number" }),
  disabled: boolean("disabled").notNull().default(false),
  /** Admin nommé dans Administration › Utilisateurs (en plus d'ADMIN_EMAILS). Ne vaut que pour une adresse du domaine. */
  isAdmin: boolean("is_admin").notNull().default(false),
  /** Founder (échelon au-dessus d'admin, en plus de FOUNDER_EMAILS) : nommé par un founder. Implique admin. */
  isFounder: boolean("is_founder").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
});

/**
 * Liste blanche des invités (adresses hors domaine autorisé).
 * Alimentée plus tard par l'interface admin ; en attendant : `npm run admin:guest`.
 */
export const guestAccess = pgTable("guest_access", {
  email: text("email").primaryKey(),
  note: text("note"),
  invitedBy: uuid("invited_by").references(() => users.id, { onDelete: "set null" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const challengeStep = pgEnum("challenge_step", ["email_code", "totp", "totp_setup"]);
export const challengePurpose = pgEnum("challenge_purpose", ["login", "reset"]);

/** Une tentative de connexion en cours (durée de vie 15 min). */
export const loginChallenges = pgTable(
  "login_challenges",
  {
    /** SHA-256 du jeton stocké dans le cookie `cp_login`. */
    idHash: text("id_hash").primaryKey(),
    email: text("email").notNull(),
    /** false = adresse non autorisée : on affiche le même écran mais aucun code n'est valide. */
    allowed: boolean("allowed").notNull(),
    step: challengeStep("step").notNull(),
    purpose: challengePurpose("purpose").notNull().default("login"),
    codeHash: text("code_hash"),
    codeExpiresAt: timestamp("code_expires_at", { withTimezone: true }),
    codeSentAt: timestamp("code_sent_at", { withTimezone: true }),
    attempts: integer("attempts").notNull().default(0),
    pendingTotpSecretEnc: text("pending_totp_secret_enc"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("login_challenges_email_idx").on(t.email, t.createdAt)],
);

export const sessions = pgTable(
  "sessions",
  {
    /** SHA-256 du jeton stocké dans le cookie `demo_session`. */
    idHash: text("id_hash").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ip: text("ip"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

/** Journal d'audit des événements d'authentification. */
export const authEvents = pgTable(
  "auth_events",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    email: text("email"),
    type: text("type").notNull(),
    ip: text("ip"),
    meta: jsonb("meta"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("auth_events_email_type_idx").on(t.email, t.type, t.createdAt)],
);

/* ─────────────────────────────  MÉTIER  ─────────────────────────────
 * Les tables alimentées par l'ETL n8n (Attio → PostgreSQL) vivront dans
 * un schéma Postgres dédié `data` (cf. CLAUDE.md), à côté de ce schéma `public`
 * réservé à l'application. À créer avec le job « PostgreSQL + migration ETL ».
 * Les tables ci-dessous sont saisies dans l'intranet (rien ne vient d'Attio).
 */

/**
 * Suivi manuel d'une levée (tableau de bord « Levées ») : une ligne par cas relevé à la main.
 * kind : `erreur` (erreur de paiement vue au rapprochement bancaire), `partiel` (paiement partiel),
 * `attente` (liste d'attente : décidé mais ne pourra pas payer dans les 72 h). Cf. ENTRY_KINDS (src/lib/levees.ts).
 */
export const leveeEntries = pgTable(
  "levee_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** obj_operations.record_id */
    operationId: text("operation_id").notNull(),
    kind: text("kind").notNull(),
    account: text("account").notNull().default(""),
    expectedAmount: numeric("expected_amount", { precision: 14, scale: 2, mode: "number" }),
    receivedAmount: numeric("received_amount", { precision: 14, scale: 2, mode: "number" }),
    refundAmount: numeric("refund_amount", { precision: 14, scale: 2, mode: "number" }),
    /** « Fait ? » pour une erreur, « Place réservée ? » pour la liste d'attente. */
    flag: boolean("flag").notNull().default(false),
    note: text("note"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("levee_entries_op_idx").on(t.operationId, t.kind, t.createdAt)],
);

/**
 * Planning d'une opération (rubrique Opérations) : type, limite d'investisseurs, dates prévues et réalisées des jalons.
 * Une date réalisée non saisie est déduite des souscriptions quand c'est possible (première signature, allocation atteinte…).
 */
export const operationPlans = pgTable("operation_plans", {
  /** obj_operations.record_id */
  operationId: text("operation_id").primaryKey(),
  /** `privee` (limite d'investisseurs) ou `publique`. */
  kind: text("kind").notNull().default("privee"),
  investorLimit: integer("investor_limit"),
  presubOpenAt: date("presub_open_at", { mode: "string" }),
  subOpenAt: date("sub_open_at", { mode: "string" }),
  allocSignedAt: date("alloc_signed_at", { mode: "string" }),
  allocPaidAt: date("alloc_paid_at", { mode: "string" }),
  capitalIncreaseAt: date("capital_increase_at", { mode: "string" }),
  validationAt: date("validation_at", { mode: "string" }),
  certificatesAt: date("certificates_at", { mode: "string" }),
  /** Dates réalisées saisies à la main (priment sur celles déduites des souscriptions). */
  presubOpenDoneAt: date("presub_open_done_at", { mode: "string" }),
  subOpenDoneAt: date("sub_open_done_at", { mode: "string" }),
  allocSignedDoneAt: date("alloc_signed_done_at", { mode: "string" }),
  allocPaidDoneAt: date("alloc_paid_done_at", { mode: "string" }),
  capitalIncreaseDoneAt: date("capital_increase_done_at", { mode: "string" }),
  validationDoneAt: date("validation_done_at", { mode: "string" }),
  certificatesDoneAt: date("certificates_done_at", { mode: "string" }),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Standard des tâches d'une levée, éditable dans Administration. `id` stable (les coches d'operation_task_checks
 * pointent dessus). `audience` : `both` (tous types), `privee` ou `publique`.
 */
export const operationTasks = pgTable("operation_tasks", {
  id: text("id").primaryKey(),
  /** Index de la phase dans PHASES (src/lib/levees.ts). */
  phase: integer("phase").notNull(),
  position: integer("position").notNull().default(0),
  action: text("action").notNull(),
  /** Responsables (valeurs de list_options, liste `task_who`). */
  who: text("who").array().notNull().default([]),
  /** Outils (valeurs de list_options, liste `task_tool`). */
  tool: text("tool").array().notNull().default([]),
  audience: text("audience").notNull().default("both"),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Valeurs des listes déroulantes modifiables dans Administration › Listes d'options (registre : OPTION_LISTS,
 * src/lib/optionLists.ts) : types de document des liens, responsables et outils des tâches…
 */
export const listOptions = pgTable(
  "list_options",
  {
    list: text("list").notNull(),
    label: text("label").notNull(),
    position: integer("position").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.list, t.label] })],
);

/** Tâches standard cochées pour une opération (id de tâche = STANDARD_TASKS, src/lib/levees.ts). Pas de ligne = à faire. */
export const operationTaskChecks = pgTable(
  "operation_task_checks",
  {
    operationId: text("operation_id").notNull(),
    taskId: text("task_id").notNull(),
    doneBy: uuid("done_by").references(() => users.id, { onDelete: "set null" }),
    doneAt: timestamp("done_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.operationId, t.taskId] })],
);


/**
 * Liens vers les documents des opérations (DocSend, Pappers, Drive…), page Ressources > Liens.
 * Pas d'opération = document de la maison Société Exemple (deck général). `type` = une valeur de la liste `link_type` (Deck, DIS, Statuts…).
 */
export const operationLinks = pgTable(
  "operation_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** obj_operations.record_id ; null = Société Exemple, toutes opérations confondues. */
    operationId: text("operation_id"),
    type: text("type").notNull(),
    /** Lien à partager (lien personnalisé DocSend quand il existe). */
    url: text("url").notNull(),
    /** Lien d'origine (avant personnalisation), conservé de l'ancien Google Sheet. */
    originalUrl: text("original_url"),
    /** Le destinataire peut télécharger le document. */
    downloadable: boolean("downloadable").notNull().default(false),
    note: text("note"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("operation_links_op_idx").on(t.operationId, t.type)],
);

/* ─────────────────────────────  TICKETING  ─────────────────────────────
 * Questions internes (Opérations › Ticketing), reprise de la base Notion « Tickets ». Pas de statut : réponse vide =
 * en attente, remplie = traitée. Les personnes sont des adresses email (minuscules) : lisibles en base, et de quoi
 * retrouver quelqu'un dans Slack le jour où un P1 y sera notifié.
 */

/** Contenu binaire (pièces jointes). */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

export const tickets = pgTable(
  "tickets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** `question` (aujourd'hui) ; `task` à venir : même ticket, plus une échéance et le lien du canal Slack. Cf. TICKET_KINDS. */
    kind: text("kind").notNull().default("question"),
    question: text("question").notNull(),
    /** 1 bloquant, 2 important, 3 quand vous pouvez (PRIORITIES, src/lib/tickets.ts). */
    priority: integer("priority").notNull().default(2),
    /** obj_operations.record_id ; null = général (hors opération). */
    operationId: text("operation_id"),
    /** « Pour qui » : les personnes qui doivent répondre. */
    assignees: text("assignees").array().notNull().default([]),
    /** « Posée par » : la personne connectée qui a créé le ticket. */
    askedBy: text("asked_by").notNull(),
    answer: text("answer"),
    answeredBy: text("answered_by"),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
    /** « Publiable en externe » : la réponse peut être reprise telle quelle devant un investisseur (décochée par défaut). */
    publicAnswer: boolean("public_answer").notNull().default(false),
    /** Tâches (à venir) : échéance et canal Slack où l'on avance. */
    deadline: date("deadline", { mode: "string" }),
    slackUrl: text("slack_url"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** Dernier changement visible (création, question modifiée, réponse) : au-delà de sa lecture, un ticket redevient « nouveau ». */
    activityAt: timestamp("activity_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("tickets_activity_idx").on(t.activityAt), index("tickets_asked_by_idx").on(t.askedBy)],
);

/** Dernière lecture d'un ticket par une personne (ouverture du détail). Pas de ligne = jamais lu. */
export const ticketReads = pgTable(
  "ticket_reads",
  {
    ticketId: uuid("ticket_id")
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    readAt: timestamp("read_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.ticketId, t.userId] })],
);

/** Pièces jointes d'un ticket (capture, PDF, mail…), stockées en base : quelques Mo au plus, servies par /api/tickets/pieces/[id]. */
export const ticketAttachments = pgTable(
  "ticket_attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ticketId: uuid("ticket_id")
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    contentType: text("content_type").notNull(),
    size: integer("size").notNull(),
    data: bytea("data").notNull(),
    uploadedBy: text("uploaded_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("ticket_attachments_ticket_idx").on(t.ticketId)],
);

/* ─────────────────────────────  RESSOURCES  ───────────────────────────── */

/**
 * Interventions des dirigeants dans les médias (Ressources › Médias), à partager par les sales. `appearedOn` = date de
 * l'intervention (pas de l'ajout). `media` en texte libre, avec les médias déjà saisis proposés. `speakers` = valeurs
 * de la liste d'options `media_speaker`.
 */
export const mediaAppearances = pgTable(
  "media_appearances",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    appearedOn: date("appeared_on", { mode: "string" }).notNull(),
    media: text("media").notNull(),
    title: text("title"),
    url: text("url").notNull(),
    speakers: text("speakers").array().notNull().default([]),
    note: text("note"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("media_appearances_date_idx").on(t.appearedOn)],
);

/**
 * Journal des actions (Opérations › Journal), saisies depuis le crayon des tableaux de bord : une décision prise pour
 * améliorer un KPI. `kpis` = étapes visées (r0, r1, hub, kyc, client ; au moins une). `scope` : « cohorts » = les
 * cohortes listées dans `cohorts` (débuts de semaine ou de mois selon `granularity`, base date d'entrée du lead) ;
 * « from_date » = toutes les cohortes entrées à partir de `startedOn` (changement de process). L'impact est recalculé
 * à la lecture depuis les dates de chaque étape : rien n'est historisé.
 */
export const actionLog = pgTable(
  "action_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Type d'action (ACTION_KINDS, src/lib/actionLog.ts) : `cohort` ou `errors`. */
    kind: text("kind").notNull().default("cohort"),
    startedOn: date("started_on", { mode: "string" }).notNull(),
    title: text("title").notNull(),
    note: text("note"),
    /** Champs propres au type : `errors` = { systems, codes }. Le type `cohort` garde ses colonnes ci-dessous. */
    params: jsonb("params").$type<Record<string, unknown>>().notNull().default({}),
    kpis: text("kpis").array().notNull(),
    scope: text("scope").notNull().default("cohorts"),
    granularity: text("granularity").notNull().default("week"),
    cohorts: date("cohorts", { mode: "string" }).array().notNull().default([]),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("action_log_date_idx").on(t.startedOn)],
);

/**
 * Prestataires rémunérés sur facture (Tableaux de bord › Commissions, admins seulement). `memberId` = l'utilisateur
 * Attio (obj_workspace_users.member_id) qui porte ses commissions : closer d'une souscription (`advisor_1`) pour
 * l'OP, conseiller de la fiche People pour le KYC ; vide = pas de commission (fixe seulement). `vatRate` = taux
 * proposé sur ses nouvelles factures (0 en micro-entreprise).
 */
export const prestataires = pgTable("prestataires", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  memberId: text("member_id"),
  /** `micro` ou `societe` (COMMISSION_ENTITIES, src/lib/commissions.ts). */
  entity: text("entity").notNull().default("micro"),
  vatRate: numeric("vat_rate", { precision: 5, scale: 4, mode: "number" }).notNull().default(0),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Factures des prestataires (Commissions › Suivi, reprise de l'onglet « Suivi » de l'Excel). `kind` : `fixe`, `op`
 * (commission d'une opération, `operationId`), `kyc` (KYC des semaines terminées avant `kycUntil`), `autre`. Le
 * rapprochement avec le calculateur se fait sur prestataire × opération et prestataire × KYC cumulé : rien n'est
 * historisé, sauf `baseAmount` = collecte (op) ou nombre de KYC (kyc) retenus au moment de la saisie depuis le
 * calculateur, pour expliquer un écart plus tard. `status` : `envoyee` ou `payee`.
 */
export const commissionInvoices = pgTable(
  "commission_invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    prestataireId: uuid("prestataire_id").notNull().references(() => prestataires.id, { onDelete: "restrict" }),
    invoiceNumber: text("invoice_number"),
    issuedOn: date("issued_on", { mode: "string" }).notNull(),
    kind: text("kind").notNull().default("fixe"),
    /** obj_operations.record_id (kind = op) */
    operationId: text("operation_id"),
    kycUntil: date("kyc_until", { mode: "string" }),
    amountHt: numeric("amount_ht", { precision: 14, scale: 2, mode: "number" }).notNull(),
    vatRate: numeric("vat_rate", { precision: 5, scale: 4, mode: "number" }).notNull().default(0),
    status: text("status").notNull().default("envoyee"),
    baseAmount: numeric("base_amount", { precision: 14, scale: 2, mode: "number" }),
    comment: text("comment"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("commission_invoices_prestataire_idx").on(t.prestataireId, t.kind),
    index("commission_invoices_date_idx").on(t.issuedOn),
  ],
);

/**
 * Tableaux de bord › KYC › Consignes : les consignes du process KYC, une étape par ligne (titre + texte libre),
 * dans l'ordre `position`. Modifiables par tout utilisateur connecté.
 */
export const kycGuidelines = pgTable("kyc_guidelines", {
  id: uuid("id").primaryKey().defaultRandom(),
  position: integer("position").notNull().default(0),
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Tableaux de bord › KYC › Commentaires types : `body` = le commentaire saisi tel quel dans Hub (il part dans la
 * notification Hub et remonte dans Attio, où le modèle de mail de relance le reprend : c'est lui qu'on standardise).
 * `useCase` = note facultative (dans quels cas l'utiliser). `uses` = nombre de copies depuis l'intranet.
 * Modifiables par tout utilisateur connecté.
 */
export const kycComments = pgTable("kyc_comments", {
  id: uuid("id").primaryKey().defaultRandom(),
  position: integer("position").notNull().default(0),
  useCase: text("use_case"),
  body: text("body").notNull(),
  uses: integer("uses").notNull().default(0),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Administration › Accès aux vues : rôle minimum d'une vue (`href` = onglet de `NAV`, registre `VIEWS` dans
 * src/lib/views.ts) et sa restriction propre (`scoped`, seulement pour les vues de `VIEW_SCOPES`). Pas de ligne =
 * le défaut du code. Modifiable par les admins seulement.
 */
export const viewAccess = pgTable("view_access", {
  href: text("href").primaryKey(),
  minRole: userRole("min_role").notNull(),
  scoped: boolean("scoped").notNull().default(false),
  /** Niveau minimum pour modifier (vues de `VIEW_EDIT` seulement ; vide = défaut du code). */
  editMinRole: userRole("edit_min_role"),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Tableaux de bord › Acquisition › Créer un lien UTM : liens générés selon la nomenclature UTM (`src/lib/utm.ts`).
 * Gardés pour l'historique (qui, quand, pour quoi) et pour proposer les valeurs déjà utilisées avant même qu'un lead
 * n'arrive par le lien. `template` = clé du modèle par canal choisi (vide = saisie libre). Ouvert à tous.
 */
export const utmLinks = pgTable(
  "utm_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    template: text("template"),
    destination: text("destination").notNull(),
    utmSource: text("utm_source").notNull(),
    utmMedium: text("utm_medium").notNull(),
    utmCampaign: text("utm_campaign").notNull(),
    utmContent: text("utm_content"),
    utmTerm: text("utm_term"),
    url: text("url").notNull(),
    note: text("note"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("utm_links_created_idx").on(t.createdAt)],
);

/**
 * Ressources de vente : qui voit chaque document d'un kit (Ressources › Ressources de vente). Réglé par les founders
 * depuis la page ; pas de ligne = défaut du code (`KIT_DOCS` dans src/lib/vente.ts).
 */
export const salesResourceAccess = pgTable(
  "sales_resource_access",
  {
    kit: text("kit").notNull(),
    doc: text("doc").notNull(),
    /** `all` = tous ceux qui voient la vue ; `founders` = founders seulement. */
    audience: text("audience").notNull(),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.kit, t.doc] })],
);

/**
 * Stack & erreurs : problèmes marqués résolus (la table `error_logs` appartient aux workflows, l'app n'y écrit pas).
 * Un problème = flux × code × objet (`entity_type` / `entity_id` vides quand l'erreur n'a pas d'objet). `scope` :
 * « issue » = ce problème ; « code » = tous les problèmes du flux × code vus jusque-là (`entity_*` vides). Un problème
 * revu dans `error_logs` après `resolved_at` repasse « à traiter » (marqué « revenu »). Lignes jamais modifiées :
 * l'historique des résolutions reste lisible ; « Rouvrir » supprime la ligne.
 */
export const errorResolutions = pgTable(
  "error_resolutions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    scope: text("scope").notNull().default("issue"),
    system: text("system").notNull(),
    code: text("code").notNull().default(""),
    entityType: text("entity_type").notNull().default(""),
    entityId: text("entity_id").notNull().default(""),
    /** Photo au moment de la résolution : niveau le plus grave, dernier message, nombre de problèmes couverts. */
    level: text("level").notNull(),
    message: text("message"),
    issues: integer("issues").notNull().default(1),
    /** Motif (RESOLUTION_REASONS, src/lib/stack.ts) et note libre. */
    reason: text("reason").notNull(),
    note: text("note"),
    resolvedBy: uuid("resolved_by").references(() => users.id, { onDelete: "set null" }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("error_resolutions_key_idx").on(t.system, t.code), index("error_resolutions_at_idx").on(t.resolvedAt)],
);

/** Réglages d'un kit de vente posés par les founders (aujourd'hui : `scenario` = variante d'opération affichée). */
export const salesKitSettings = pgTable(
  "sales_kit_settings",
  {
    kit: text("kit").notNull(),
    key: text("key").notNull(),
    value: text("value").notNull(),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.kit, t.key] })],
);
