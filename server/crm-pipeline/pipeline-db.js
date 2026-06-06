// A1 CRM Pipeline — DB access layer
//
// Mirrors the `app.js` patterns (prepared statements, org scoping, JSON
// helpers) so the new Pipeline module sits naturally next to the existing
// `crm_*` tables without crossing concerns.

import crypto from "node:crypto";

function randomId(prefix) {
  return `${prefix}-${crypto.randomBytes(8).toString("hex")}`;
}

function safeJson(value, fallback) {
  if (value === null || value === undefined || value === "") return fallback;
  if (typeof value === "object") return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

function nowIso() { return new Date().toISOString(); }

/** Default pipeline + stages seeded on first access for an org. */
export function ensureDefaultPipeline(db, orgId) {
  const existing = db.prepare("SELECT id FROM pipeline_pipelines WHERE org_id = ? AND is_default = 1").get(orgId);
  if (existing) return existing.id;
  const pipelineId = randomId("pipeline");
  const now = nowIso();
  db.prepare(`
    INSERT INTO pipeline_pipelines (id, org_id, name, description, is_default, position, created_at, updated_at)
    VALUES (?, ?, ?, ?, 1, 0, ?, ?)
  `).run(pipelineId, orgId, "Default pipeline", "Auto-created on first use.", now, now);
  const stages = [
    { name: "Lead",        probability: 10,  is_won: 0, is_lost: 0, color: "#94a3b8" },
    { name: "Qualified",   probability: 30,  is_won: 0, is_lost: 0, color: "#38bdf8" },
    { name: "Proposal",    probability: 60,  is_won: 0, is_lost: 0, color: "#f59e0b" },
    { name: "Negotiation", probability: 80,  is_won: 0, is_lost: 0, color: "#a855f7" },
    { name: "Won",         probability: 100, is_won: 1, is_lost: 0, color: "#10b981" },
    { name: "Lost",        probability: 0,   is_won: 0, is_lost: 1, color: "#ef4444" }
  ];
  const insertStage = db.prepare(`
    INSERT INTO pipeline_stages (id, org_id, pipeline_id, name, position, probability, is_won, is_lost, color, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stages.forEach((stage, index) => {
    insertStage.run(randomId("stage"), orgId, pipelineId, stage.name, index, stage.probability, stage.is_won, stage.is_lost, stage.color, now);
  });
  return pipelineId;
}

// ─── Pipelines & stages ─────────────────────────────────────────────────────

export function listPipelines(db, orgId) {
  const pipelines = db.prepare("SELECT * FROM pipeline_pipelines WHERE org_id = ? ORDER BY position, name").all(orgId);
  const stages = db.prepare("SELECT * FROM pipeline_stages WHERE org_id = ? ORDER BY position").all(orgId);
  return pipelines.map(p => ({
    ...p,
    stages: stages.filter(s => s.pipeline_id === p.id)
  }));
}

// ─── Deals ──────────────────────────────────────────────────────────────────

export function listDeals(db, orgId, filters = {}) {
  const where = ["d.org_id = ?"];
  const params = [orgId];
  if (filters.stageId)    { where.push("d.stage_id = ?"); params.push(filters.stageId); }
  if (filters.pipelineId) { where.push("d.pipeline_id = ?"); params.push(filters.pipelineId); }
  if (filters.ownerId)    { where.push("d.owner_user_id = ?"); params.push(filters.ownerId); }
  if (filters.status)     { where.push("d.status = ?"); params.push(filters.status); }
  const sql = `
    SELECT d.*,
           c.full_name AS contact_name,
           c.email     AS contact_email,
           o.name      AS organization_name,
           s.name      AS stage_name,
           s.probability AS stage_probability
    FROM pipeline_deals d
    LEFT JOIN pipeline_contacts c       ON c.id = d.contact_id
    LEFT JOIN pipeline_organizations o  ON o.id = d.organization_id
    LEFT JOIN pipeline_stages s         ON s.id = d.stage_id
    WHERE ${where.join(" AND ")}
    ORDER BY d.updated_at DESC
    LIMIT ?
  `;
  return db.prepare(sql).all(...params, filters.limit || 200);
}

export function getDeal(db, orgId, dealId) {
  return db.prepare(`
    SELECT d.*,
           c.full_name AS contact_name,
           c.email     AS contact_email,
           o.name      AS organization_name,
           s.name      AS stage_name,
           s.probability AS stage_probability,
           p.name      AS pipeline_name
    FROM pipeline_deals d
    LEFT JOIN pipeline_contacts c       ON c.id = d.contact_id
    LEFT JOIN pipeline_organizations o  ON o.id = d.organization_id
    LEFT JOIN pipeline_stages s         ON s.id = d.stage_id
    LEFT JOIN pipeline_pipelines p      ON p.id = d.pipeline_id
    WHERE d.org_id = ? AND d.id = ?
  `).get(orgId, dealId) || null;
}

export function moveDealStage(db, orgId, dealId, stageId) {
  const now = nowIso();
  const stage = db.prepare("SELECT * FROM pipeline_stages WHERE org_id = ? AND id = ?").get(orgId, stageId);
  if (!stage) {
    const err = new Error("Stage not found");
    err.statusCode = 404;
    throw err;
  }
  const status = stage.is_won ? "won" : stage.is_lost ? "lost" : "open";
  const closedAt = (stage.is_won || stage.is_lost) ? now : null;
  db.prepare(`
    UPDATE pipeline_deals SET stage_id = ?, status = ?, closed_at = ?, updated_at = ?
    WHERE org_id = ? AND id = ?
  `).run(stageId, status, closedAt, now, orgId, dealId);
  return getDeal(db, orgId, dealId);
}

// ─── Contacts & organizations ───────────────────────────────────────────────

export function listContacts(db, orgId, filters = {}) {
  const sql = `
    SELECT c.*, o.name AS organization_name
    FROM pipeline_contacts c
    LEFT JOIN pipeline_organizations o ON o.id = c.organization_id
    WHERE c.org_id = ?
    ORDER BY c.updated_at DESC
    LIMIT ?
  `;
  return db.prepare(sql).all(orgId, filters.limit || 200);
}

export function listOrganizations(db, orgId, filters = {}) {
  return db.prepare(`
    SELECT * FROM pipeline_organizations
    WHERE org_id = ?
    ORDER BY updated_at DESC
    LIMIT ?
  `).all(orgId, filters.limit || 200);
}

// ─── Activities & conversations ─────────────────────────────────────────────

export function listActivities(db, orgId, filters = {}) {
  const where = ["a.org_id = ?"];
  const params = [orgId];
  if (filters.dealId) { where.push("a.deal_id = ?"); params.push(filters.dealId); }
  if (filters.contactId) { where.push("a.contact_id = ?"); params.push(filters.contactId); }
  if (filters.kind) { where.push("a.kind = ?"); params.push(filters.kind); }
  return db.prepare(`
    SELECT a.*, d.title AS deal_title, c.full_name AS contact_name
    FROM pipeline_activities a
    LEFT JOIN pipeline_deals d    ON d.id = a.deal_id
    LEFT JOIN pipeline_contacts c ON c.id = a.contact_id
    WHERE ${where.join(" AND ")}
    ORDER BY a.occurred_at DESC
    LIMIT ?
  `).all(...params, filters.limit || 100);
}

export function listConversations(db, orgId, filters = {}) {
  return db.prepare(`
    SELECT conv.*, c.full_name AS contact_name, d.title AS deal_title,
           (SELECT body FROM pipeline_messages m WHERE m.conversation_id = conv.id ORDER BY sent_at DESC LIMIT 1) AS last_message_body
    FROM pipeline_conversations conv
    LEFT JOIN pipeline_contacts c ON c.id = conv.contact_id
    LEFT JOIN pipeline_deals d    ON d.id = conv.deal_id
    WHERE conv.org_id = ?
    ORDER BY conv.last_message_at DESC
    LIMIT ?
  `).all(orgId, filters.limit || 50);
}

// ─── Integrations ───────────────────────────────────────────────────────────

export function listIntegrations(db, orgId) {
  return db.prepare("SELECT * FROM pipeline_integrations WHERE org_id = ? ORDER BY connector_key").all(orgId);
}

export function getIntegration(db, orgId, key) {
  return db.prepare("SELECT * FROM pipeline_integrations WHERE org_id = ? AND connector_key = ?").get(orgId, key) || null;
}

export function upsertIntegration(db, orgId, integration) {
  const now = nowIso();
  const existing = getIntegration(db, orgId, integration.connector_key);
  if (existing) {
    db.prepare(`
      UPDATE pipeline_integrations
      SET status = ?, environment = ?, config = ?, secret_hash = ?, secret_fingerprint = ?,
          scopes = ?, capabilities = ?, updated_at = ?
      WHERE org_id = ? AND id = ?
    `).run(
      integration.status || existing.status,
      integration.environment || existing.environment,
      JSON.stringify(integration.config || safeJson(existing.config, {})),
      integration.secret_hash || existing.secret_hash,
      integration.secret_fingerprint || existing.secret_fingerprint,
      JSON.stringify(integration.scopes || safeJson(existing.scopes, [])),
      JSON.stringify(integration.capabilities || safeJson(existing.capabilities, [])),
      now,
      orgId,
      existing.id
    );
    return getIntegration(db, orgId, integration.connector_key);
  }
  const id = randomId("pipeline-int");
  db.prepare(`
    INSERT INTO pipeline_integrations (
      id, org_id, connector_key, display_name, status, environment, auth_type,
      config, secret_hash, secret_fingerprint, scopes, capabilities, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id, orgId, integration.connector_key, integration.display_name,
    integration.status || "planned",
    integration.environment || "sandbox",
    integration.auth_type || "api-key",
    JSON.stringify(integration.config || {}),
    integration.secret_hash || null,
    integration.secret_fingerprint || null,
    JSON.stringify(integration.scopes || []),
    JSON.stringify(integration.capabilities || []),
    now, now
  );
  return getIntegration(db, orgId, integration.connector_key);
}

// ─── Audit log ──────────────────────────────────────────────────────────────

export function appendAudit(db, orgId, entry) {
  db.prepare(`
    INSERT INTO pipeline_audit_log (org_id, actor_user_id, action, target_type, target_id, payload, occurred_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    orgId,
    entry.actor_user_id || null,
    entry.action,
    entry.target_type || null,
    entry.target_id || null,
    JSON.stringify(entry.payload || {}),
    nowIso()
  );
}
