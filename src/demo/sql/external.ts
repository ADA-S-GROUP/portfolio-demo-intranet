/**
 * Démo : tables « externes » (alimentées en production par un ETL CRM → PostgreSQL) recréées dans la base embarquée.
 * L'application les lit sans jamais y écrire. Les `mart_*` sont des vues matérialisées calculées à partir des `obj_*`,
 * ce qui garde toutes les données factices cohérentes entre elles.
 */

export const EXTERNAL_DDL = /* sql */ `
CREATE TABLE obj_workspace_users (
  member_id text PRIMARY KEY,
  full_name text,
  email_address text
);

CREATE TABLE obj_operations (
  record_id text PRIMARY KEY,
  deal_name text,
  hub_status text,
  target_amount numeric,
  created_at timestamp,
  last_seen_at timestamptz,
  is_deleted boolean NOT NULL DEFAULT false,
  deleted_at timestamptz
);

CREATE TABLE obj_people (
  record_id text PRIMARY KEY,
  full_name text,
  first_name text,
  last_name text,
  email_address text,
  phone_number text,
  phone_numbers text[],
  created_at timestamp,
  person_type text,
  lifecycle_stage text,
  advisor uuid,
  assigned_to uuid,
  source_trackee_l1 text,
  source_trackee_l2 text,
  source_declaree_l1 text,
  source_declaree_l2 text,
  lead_channel text,
  lead_source text,
  lead_support text,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  utm_content text,
  utm_term text,
  next_interaction date,
  profile_hub text,
  isin_hub_8 boolean,
  input_date_r0 date,
  input_date_r1_8 date,
  last_seen_at timestamptz,
  is_deleted boolean NOT NULL DEFAULT false,
  deleted_at timestamptz
);

CREATE TABLE obj_profile_hub (
  record_id text PRIMARY KEY,
  person text,
  hub_id integer,
  hub_name_5 text,
  hub_persona text,
  hub_accounts_many uuid[],
  hub_signup_date date,
  first_investment_operation text,
  first_investment_ts timestamp,
  input_date_r0 date,
  input_date_r1_8 date,
  input_lost_reason text,
  created_at timestamp,
  last_seen_at timestamptz,
  is_deleted boolean NOT NULL DEFAULT false,
  deleted_at timestamptz
);

CREATE TABLE obj_accounts (
  record_id text PRIMARY KEY,
  hub_id integer,
  hub_name text,
  type_7 text,
  account_creation_date date,
  kyc_first_completion_ts timestamp,
  kyc_first_validation_ts timestamp,
  kyc_first_refusal_ts timestamp,
  kyc_last_completion_ts timestamp,
  hors_agrement boolean,
  created_at timestamp,
  last_seen_at timestamptz,
  is_deleted boolean NOT NULL DEFAULT false,
  deleted_at timestamptz
);

CREATE TABLE obj_investments (
  record_id text PRIMARY KEY,
  account uuid,
  operation uuid,
  intent_amount numeric,
  intent_date date,
  signature_date date,
  paiement_emis date,
  payment_date date,
  validation_date date,
  status text,
  advisor_1 uuid,
  created_at timestamp,
  last_update timestamp,
  last_seen_at timestamptz,
  is_deleted boolean NOT NULL DEFAULT false,
  deleted_at timestamptz
);

CREATE TABLE obj_ad_spend_daily (
  platform text,
  date date,
  account_id text,
  account_name text,
  campaign_id text,
  campaign_name text,
  adset_id text,
  adset_name text,
  ad_id text,
  ad_name text,
  spend_eur numeric,
  currency_original text,
  spend_original numeric,
  impressions integer,
  clicks integer,
  platform_leads numeric,
  synced_at timestamptz DEFAULT now()
);

CREATE TABLE obj_calls (
  id text PRIMARY KEY,
  createdat timestamp,
  startedat timestamp,
  direction text,
  status text,
  outcome text,
  sequence_id text,
  phone text,
  contact_id text,
  caller_phone text,
  duration integer
);

CREATE TABLE sales_phone_mapping (
  caller_phone text PRIMARY KEY,
  sales_full_name text
);

CREATE TABLE error_logs (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  log_day date NOT NULL,
  first_seen_at timestamptz,
  last_seen_at timestamptz NOT NULL,
  system text NOT NULL,
  level text NOT NULL,
  code text,
  message text,
  details jsonb,
  entity_type text,
  entity_id text,
  source_workflow text,
  execution_id text,
  occurrences integer NOT NULL DEFAULT 1
);

CREATE TABLE hub_segments (
  id integer PRIMARY KEY,
  name text,
  synced_at timestamptz DEFAULT now()
);

CREATE TABLE hub_users (
  id integer PRIMARY KEY,
  email text,
  first_name text,
  last_name text,
  active boolean,
  segment_ids integer[],
  synced_at timestamptz DEFAULT now()
);

CREATE TABLE hub_accounts (
  id integer PRIMARY KEY,
  user_id integer,
  label text,
  type text,
  kyc_status text,
  synced_at timestamptz DEFAULT now()
);
`;

/** Vues calculées sur les obj_* (créées après le chargement des données). */
export const MARTS_DDL = /* sql */ `
CREATE MATERIALIZED VIEW mart_investments AS
SELECT i.record_id, i.account, i.operation, i.intent_amount, i.intent_date, i.signature_date, i.paiement_emis,
       i.payment_date, i.validation_date, i.status, i.advisor_1, i.created_at, i.last_update,
       a.type_7 AS account_type_7, a.hub_name AS account_hub_name
FROM obj_investments i
LEFT JOIN obj_accounts a ON a.record_id = i.account::text
WHERE NOT i.is_deleted;

CREATE MATERIALIZED VIEW mart_calls AS
SELECT c.*, m.sales_full_name
FROM obj_calls c LEFT JOIN sales_phone_mapping m ON m.caller_phone = c.caller_phone;

CREATE MATERIALIZED VIEW mart_investor_funnel AS
WITH acc AS (
  SELECT pv.record_id AS profile_id, a.*
  FROM obj_profile_hub pv CROSS JOIN LATERAL unnest(pv.hub_accounts_many) u(account_id)
  JOIN obj_accounts a ON a.record_id = u.account_id::text AND NOT a.is_deleted
  WHERE NOT pv.is_deleted
),
acc_agg AS (
  SELECT profile_id, COUNT(*) AS nb, MIN(account_creation_date)::timestamp AS first_created,
         MIN(kyc_first_completion_ts) FILTER (WHERE type_7 <> 'REFUSED') AS first_kyc,
         bool_or(kyc_first_completion_ts IS NOT NULL AND type_7 <> 'REFUSED') AS has_kyc
  FROM acc GROUP BY profile_id
),
inv AS (
  SELECT acc.profile_id, i.operation, MIN(i.payment_date) AS paid_d, SUM(i.intent_amount) FILTER (WHERE i.payment_date IS NOT NULL) AS paid
  FROM obj_investments i JOIN acc ON acc.record_id = i.account::text
  WHERE NOT i.is_deleted
  GROUP BY 1, 2
),
inv_agg AS (
  SELECT profile_id, MIN(paid_d)::timestamp AS first_paid, COUNT(*) FILTER (WHERE paid_d IS NOT NULL) AS nb_ops,
         COALESCE(SUM(paid), 0) AS total
  FROM inv GROUP BY 1
),
base AS (
  SELECT p.*, pv.record_id AS pv_id, aa.nb, aa.first_created, aa.first_kyc, aa.has_kyc AS acc_kyc,
         ia.first_paid, ia.nb_ops, ia.total, w.full_name AS expert_name,
         COALESCE(p.input_date_r0, pv.input_date_r0) AS r0_d, COALESCE(p.input_date_r1_8, pv.input_date_r1_8) AS r1_d,
         CASE lower(btrim(COALESCE(p.utm_source, '')))
           WHEN '' THEN '(non renseigné)'
           WHEN 'meta' THEN 'meta_ads' WHEN 'facebook' THEN 'meta_ads' WHEN 'instagram' THEN 'meta_ads'
           WHEN 'google' THEN 'google_ads'
           ELSE lower(btrim(p.utm_source)) END AS utm_norm
  FROM obj_people p
  LEFT JOIN obj_profile_hub pv ON pv.record_id = p.profile_hub AND NOT pv.is_deleted
  LEFT JOIN acc_agg aa ON aa.profile_id = pv.record_id
  LEFT JOIN inv_agg ia ON ia.profile_id = pv.record_id
  LEFT JOIN obj_workspace_users w ON w.member_id = p.advisor::text
  WHERE NOT p.is_deleted
)
SELECT b.record_id AS person_id,
       b.pv_id AS profile_hub_id,
       b.person_type,
       b.created_at,
       date_trunc('week', b.created_at)::date AS cohort_week,
       date_trunc('month', b.created_at)::date AS cohort_month,
       b.lifecycle_stage,
       CASE b.lifecycle_stage WHEN 'New lead' THEN 1 WHEN 'Contacted' THEN 2 WHEN 'Qualified' THEN 3
            WHEN 'Onboarding' THEN 4 WHEN 'Client' THEN 5 WHEN 'Repeater' THEN 6 ELSE 0 END AS lifecycle_rank,
       (b.r0_d IS NOT NULL OR b.r1_d IS NOT NULL) AS has_r0,
       (b.r1_d IS NOT NULL) AS has_r1,
       b.r0_d::timestamp AS r0_at,
       b.r1_d::timestamp AS r1_at,
       (COALESCE(b.nb, 0) > 0 OR COALESCE(b.isin_hub_8, false)) AS has_hub_account,
       (COALESCE(b.nb, 0) > 0) AS fact_has_account,
       COALESCE(b.nb, 0)::int AS nb_comptes_hub,
       b.first_created AS first_account_created_at,
       b.first_kyc AS first_kyc_completed_at,
       COALESCE(b.acc_kyc, false) AS has_kyc,
       (b.first_paid IS NOT NULL) AS is_client,
       (COALESCE(b.nb_ops, 0) >= 2) AS is_repeater,
       b.first_paid AS first_investment_at,
       b.total::float8 AS total_invested,
       b.advisor AS advisor_id,
       b.expert_name AS advisor_name,
       b.utm_norm AS utm_source,
       NULLIF(btrim(COALESCE(b.utm_source, '')), '') AS utm_source_raw,
       (b.utm_norm IN ('meta_ads', 'google_ads', 'linkedin', 'newsletter', 'partenaire', 'outbound')) AS utm_source_known,
       COALESCE(NULLIF(btrim(b.utm_medium), ''), '(non renseigné)') AS utm_medium,
       COALESCE(NULLIF(btrim(b.utm_campaign), ''), '(non renseigné)') AS utm_campaign,
       COALESCE(NULLIF(btrim(b.source_trackee_l1), ''), '(non renseigné)') AS source_trackee_l1,
       COALESCE(NULLIF(btrim(b.source_trackee_l2), ''), '(non renseigné)') AS source_trackee_l2,
       (b.utm_norm IN ('meta_ads', 'google_ads') OR (b.utm_norm = 'linkedin' AND b.utm_medium IN ('cpc', 'paid', 'ads'))) AS is_paid
FROM base b;

CREATE UNIQUE INDEX ux_mart_investor_funnel_person ON mart_investor_funnel (person_id);
CREATE INDEX idx_mart_investor_funnel_profile ON mart_investor_funnel (profile_hub_id);

CREATE VIEW mart_paid_lead_campaign AS
SELECT f.person_id,
       CASE f.utm_source WHEN 'meta_ads' THEN 'meta_ads' WHEN 'google_ads' THEN 'google_ads' ELSE 'linkedin' END AS platform,
       f.utm_campaign,
       CASE WHEN EXISTS (SELECT 1 FROM obj_ad_spend_daily s WHERE s.campaign_id = f.utm_campaign) THEN 'id'
            WHEN EXISTS (SELECT 1 FROM obj_ad_spend_daily s WHERE lower(s.campaign_name) = lower(f.utm_campaign)) THEN 'nom'
            ELSE 'aucun' END AS match_type
FROM mart_investor_funnel f
WHERE f.is_paid AND f.utm_campaign <> '(non renseigné)';

CREATE INDEX idx_people_profile ON obj_people (profile_hub);
CREATE INDEX idx_inv_account ON obj_investments (account);
CREATE INDEX idx_mart_inv_account ON mart_investments (account);
CREATE INDEX idx_mart_inv_operation ON mart_investments (operation);
`;
