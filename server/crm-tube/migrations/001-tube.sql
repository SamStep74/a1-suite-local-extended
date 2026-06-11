-- A1 CRM Tube — initial schema (Milestone 1)
-- Idempotent: safe to re-run. Tables prefixed `tube_` to avoid collision
-- with the existing `crm_*` tables in the base suite.

PRAGMA foreign_keys = ON;

-- ─── Reference data ─────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS tube_tubes (
  id            TEXT PRIMARY KEY,
  org_id        TEXT NOT NULL,
  name          TEXT NOT NULL,
  description   TEXT,
  is_default    INTEGER NOT NULL DEFAULT 0,
  position      INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  UNIQUE (org_id, name)
);

CREATE TABLE IF NOT EXISTS tube_stages (
  id              TEXT PRIMARY KEY,
  org_id          TEXT NOT NULL,
  tube_id     TEXT NOT NULL REFERENCES tube_tubes(id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  position        INTEGER NOT NULL DEFAULT 0,
  probability     INTEGER NOT NULL DEFAULT 50,    -- 0..100
  is_won          INTEGER NOT NULL DEFAULT 0,
  is_lost         INTEGER NOT NULL DEFAULT 0,
  color           TEXT,
  created_at      TEXT NOT NULL,
  UNIQUE (tube_id, name)
);

-- ─── Core entities ──────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS tube_organizations (
  id              TEXT PRIMARY KEY,
  org_id          TEXT NOT NULL,
  name            TEXT NOT NULL,
  domain          TEXT,
  industry        TEXT,
  size            TEXT,
  country         TEXT,
  phone           TEXT,
  website         TEXT,
  owner_user_id   TEXT,
  source          TEXT,                            -- apollo | webflow | pixxi | manual | import
  source_id       TEXT,                            -- external id
  enrichment      TEXT,                            -- JSON: apollo + surfe merged payload
  custom_fields   TEXT,                            -- JSON
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  UNIQUE (org_id, source, source_id)
);
CREATE INDEX IF NOT EXISTS idx_tube_orgs_domain ON tube_organizations(org_id, domain);
CREATE INDEX IF NOT EXISTS idx_tube_orgs_name   ON tube_organizations(org_id, name);

CREATE TABLE IF NOT EXISTS tube_contacts (
  id                TEXT PRIMARY KEY,
  org_id            TEXT NOT NULL,
  organization_id   TEXT REFERENCES tube_organizations(id) ON DELETE SET NULL,
  first_name        TEXT,
  last_name         TEXT,
  full_name         TEXT,
  email             TEXT,
  phone             TEXT,
  title             TEXT,
  linkedin_url      TEXT,
  owner_user_id     TEXT,
  source            TEXT,
  source_id         TEXT,
  enrichment        TEXT,                          -- JSON: apollo / surfe / closely
  lead_score        INTEGER,                       -- 0..100, computed by AI signals
  status            TEXT NOT NULL DEFAULT 'new',  -- new | enriched | contacted | qualified | unqualified
  custom_fields     TEXT,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  UNIQUE (org_id, source, source_id)
);
CREATE INDEX IF NOT EXISTS idx_tube_contacts_email ON tube_contacts(org_id, email);
CREATE INDEX IF NOT EXISTS idx_tube_contacts_org   ON tube_contacts(org_id, organization_id);

CREATE TABLE IF NOT EXISTS tube_deals (
  id                TEXT PRIMARY KEY,
  org_id            TEXT NOT NULL,
  tube_id       TEXT NOT NULL REFERENCES tube_tubes(id) ON DELETE RESTRICT,
  stage_id          TEXT NOT NULL REFERENCES tube_stages(id) ON DELETE RESTRICT,
  title             TEXT NOT NULL,
  value             REAL NOT NULL DEFAULT 0,
  currency          TEXT NOT NULL DEFAULT 'AMD',
  value_amd         REAL,
  value_usd         REAL,
  contact_id        TEXT REFERENCES tube_contacts(id) ON DELETE SET NULL,
  organization_id   TEXT REFERENCES tube_organizations(id) ON DELETE SET NULL,
  owner_user_id     TEXT,
  source            TEXT,                          -- apollo | webflow | pixxi | instantly | closely | manual
  source_id         TEXT,
  status            TEXT NOT NULL DEFAULT 'open', -- open | won | lost
  win_probability   INTEGER,                       -- 0..100, AI signal
  expected_close_at TEXT,                          -- ISO date
  closed_at         TEXT,
  lost_reason       TEXT,
  custom_fields     TEXT,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  UNIQUE (org_id, source, source_id)
);
CREATE INDEX IF NOT EXISTS idx_tube_deals_stage    ON tube_deals(org_id, stage_id);
CREATE INDEX IF NOT EXISTS idx_tube_deals_contact  ON tube_deals(org_id, contact_id);
CREATE INDEX IF NOT EXISTS idx_tube_deals_owner    ON tube_deals(org_id, owner_user_id);

-- ─── Activity & conversations ───────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS tube_activities (
  id                TEXT PRIMARY KEY,
  org_id            TEXT NOT NULL,
  deal_id           TEXT REFERENCES tube_deals(id) ON DELETE SET NULL,
  contact_id        TEXT REFERENCES tube_contacts(id) ON DELETE SET NULL,
  owner_user_id     TEXT,
  kind              TEXT NOT NULL,                 -- call | email | sms | whatsapp | meeting | task | linkedin
  direction         TEXT,                          -- inbound | outbound
  subject           TEXT,
  body              TEXT,
  duration_seconds  INTEGER,
  recording_url     TEXT,
  transcript        TEXT,
  status            TEXT,                          -- scheduled | completed | no-show | failed
  integration_key   TEXT,                          -- cloudtalk | respond-io | dexatel | instantly | closely | gmail
  external_id       TEXT,
  occurred_at       TEXT NOT NULL,
  created_at        TEXT NOT NULL,
  UNIQUE (org_id, integration_key, external_id)
);
CREATE INDEX IF NOT EXISTS idx_tube_activities_deal ON tube_activities(org_id, deal_id);

CREATE TABLE IF NOT EXISTS tube_conversations (
  id                  TEXT PRIMARY KEY,
  org_id              TEXT NOT NULL,
  contact_id          TEXT REFERENCES tube_contacts(id) ON DELETE SET NULL,
  deal_id             TEXT REFERENCES tube_deals(id) ON DELETE SET NULL,
  channel             TEXT NOT NULL,               -- whatsapp | messenger | instagram | telegram | sms | email
  integration_key     TEXT NOT NULL,               -- respond-io | dexatel | gmail
  external_thread_id  TEXT,
  subject             TEXT,
  last_message_at     TEXT,
  unread_count        INTEGER NOT NULL DEFAULT 0,
  status              TEXT NOT NULL DEFAULT 'open', -- open | snoozed | resolved
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL,
  UNIQUE (org_id, integration_key, external_thread_id)
);

CREATE TABLE IF NOT EXISTS tube_messages (
  id                  TEXT PRIMARY KEY,
  org_id              TEXT NOT NULL,
  conversation_id     TEXT NOT NULL REFERENCES tube_conversations(id) ON DELETE CASCADE,
  direction           TEXT NOT NULL,              -- inbound | outbound
  body                TEXT,
  attachments         TEXT,                        -- JSON array
  external_id         TEXT,
  sent_at             TEXT NOT NULL,
  created_at          TEXT NOT NULL,
  UNIQUE (org_id, external_id)
);
CREATE INDEX IF NOT EXISTS idx_tube_messages_conv ON tube_messages(org_id, conversation_id, sent_at);

-- ─── Sequences & workflows ──────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS tube_sequences (
  id              TEXT PRIMARY KEY,
  org_id          TEXT NOT NULL,
  name            TEXT NOT NULL,
  description     TEXT,
  steps           TEXT NOT NULL,                   -- JSON: ordered list of step objects
  is_active       INTEGER NOT NULL DEFAULT 0,
  integration_key TEXT,                            -- instantly | closely
  external_id     TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tube_sequence_enrollments (
  id              TEXT PRIMARY KEY,
  org_id          TEXT NOT NULL,
  sequence_id     TEXT NOT NULL REFERENCES tube_sequences(id) ON DELETE CASCADE,
  contact_id      TEXT NOT NULL REFERENCES tube_contacts(id) ON DELETE CASCADE,
  deal_id         TEXT REFERENCES tube_deals(id) ON DELETE SET NULL,
  current_step    INTEGER NOT NULL DEFAULT 0,
  status          TEXT NOT NULL DEFAULT 'active', -- active | paused | completed | replied | unsubscribed
  external_id     TEXT,
  enrolled_at     TEXT NOT NULL,
  next_run_at     TEXT,
  -- v0.5: a (sequence, contact) pair may have at most one
  -- enrollment row. Re-enrolling an active contact is a no-op
  -- via INSERT OR IGNORE in the helper. Without this UNIQUE
  -- the route silently double-enrolls on a re-click.
  UNIQUE (sequence_id, contact_id)
);
-- Idempotent on re-run: CREATE UNIQUE INDEX IF NOT EXISTS gives
-- us the same UNIQUE guarantee for production DBs that were
-- created before the UNIQUE clause was added to CREATE TABLE.
-- SQLite stores both forms identically; the constraint is the
-- only thing that closes the concurrent-enroll race.
CREATE UNIQUE INDEX IF NOT EXISTS ux_tube_sequence_enrollments_pair
  ON tube_sequence_enrollments(sequence_id, contact_id);
CREATE INDEX IF NOT EXISTS idx_tube_seq_enroll_active ON tube_sequence_enrollments(org_id, status, next_run_at);

CREATE TABLE IF NOT EXISTS tube_workflows (
  id              TEXT PRIMARY KEY,
  org_id          TEXT NOT NULL,
  name            TEXT NOT NULL,
  description     TEXT,
  trigger         TEXT NOT NULL,                   -- JSON: {type, filter}
  conditions      TEXT,                            -- JSON: array of conditions
  actions         TEXT NOT NULL,                   -- JSON: array of actions
  is_active       INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);

-- ─── Integrations: the 10 connector cards ───────────────────────────────────

CREATE TABLE IF NOT EXISTS tube_integrations (
  id                  TEXT PRIMARY KEY,
  org_id              TEXT NOT NULL,
  connector_key       TEXT NOT NULL,               -- apollo | cloudtalk | respond-io | surfe | dexatel | make | webflow | closely | instantly | pixxi
  display_name        TEXT NOT NULL,
  status              TEXT NOT NULL DEFAULT 'planned', -- planned | connected | paused | error
  environment         TEXT NOT NULL DEFAULT 'sandbox', -- sandbox | production | test
  auth_type           TEXT NOT NULL,               -- api-key | oauth2 | bot-token | service-token
  config              TEXT,                        -- JSON: non-secret config
  secret_hash         TEXT,                        -- hashed
  secret_fingerprint  TEXT,                        -- 12-char prefix
  scopes              TEXT,                        -- JSON array
  capabilities        TEXT,                        -- JSON array
  last_health_status  TEXT,
  last_health_at      TEXT,
  last_health_latency INTEGER,
  last_sync_at        TEXT,
  last_sync_cursor    TEXT,
  note                TEXT,
  created_by_user_id  TEXT,
  updated_by_user_id  TEXT,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL,
  UNIQUE (org_id, connector_key)
);

-- Inbound event log; dedup on event_id (provider) or body hash
CREATE TABLE IF NOT EXISTS tube_integration_events (
  id              TEXT PRIMARY KEY,
  org_id          TEXT NOT NULL,
  integration_id  TEXT NOT NULL REFERENCES tube_integrations(id) ON DELETE CASCADE,
  event_id        TEXT,                            -- provider id (nullable)
  event_type      TEXT,                            -- normalized name
  payload_hash    TEXT NOT NULL,                   -- sha256 of canonical body
  payload         TEXT,                            -- JSON body (sanitized)
  received_at     TEXT NOT NULL,
  processed_at    TEXT,
  process_status  TEXT NOT NULL DEFAULT 'pending', -- pending | ok | failed | ignored
  process_error   TEXT,
  UNIQUE (org_id, integration_id, event_id, payload_hash)
);
CREATE INDEX IF NOT EXISTS idx_tube_intev_pending ON tube_integration_events(org_id, process_status, received_at);

-- Per-integration field mapping
CREATE TABLE IF NOT EXISTS tube_field_mappings (
  id                  TEXT PRIMARY KEY,
  org_id              TEXT NOT NULL,
  integration_id      TEXT NOT NULL REFERENCES tube_integrations(id) ON DELETE CASCADE,
  source_field        TEXT NOT NULL,
  target_entity       TEXT NOT NULL,               -- contact | organization | deal
  target_field        TEXT NOT NULL,
  transform           TEXT,                        -- JSON: optional transform
  UNIQUE (org_id, integration_id, source_field, target_entity, target_field)
);

-- ─── AI signals (read by the existing copilot) ──────────────────────────────

CREATE TABLE IF NOT EXISTS tube_ai_signals (
  id                TEXT PRIMARY KEY,
  org_id            TEXT NOT NULL,
  subject_type      TEXT NOT NULL,                 -- deal | contact | organization
  subject_id        TEXT NOT NULL,
  signal_type       TEXT NOT NULL,                 -- lead_score | win_probability | next_best_action | deal_health
  score             REAL,
  payload           TEXT,                          -- JSON: supporting evidence
  model_name        TEXT,                          -- gemma3:4b
  computed_at       TEXT NOT NULL,
  UNIQUE (org_id, subject_type, subject_id, signal_type, computed_at)
);
CREATE INDEX IF NOT EXISTS idx_tube_ai_subject ON tube_ai_signals(org_id, subject_type, subject_id);

-- ─── Append-only audit ──────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS tube_audit_log (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id        TEXT NOT NULL,
  actor_user_id TEXT,
  action        TEXT NOT NULL,                     -- connect | disconnect | sync.pull | sync.push | config.update | webhook.received
  target_type   TEXT,                              -- integration | deal | contact | workflow
  target_id     TEXT,
  payload       TEXT,                              -- JSON, PII-redacted
  occurred_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tube_audit_target ON tube_audit_log(org_id, target_type, target_id, occurred_at);

-- ─── Default tubes & stages seeded on first use ────────────────────────

-- Seeded lazily by `tube-db.js#ensureDefaultTube(orgId)` so we don't
-- pin default stage names in the migration.
