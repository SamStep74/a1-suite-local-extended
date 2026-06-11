// A1 CRM Tube — route handlers
//
// Mounted under the existing `/api/crm/tube/*` namespace so it lives
// inside the CRM module's authorization scope. Mirrors the route style in
// `server/app.js` (auth check, role check, normalized response shape).

import crypto from "node:crypto";
import {
  ensureDefaultTube,
  listTubes,
  listDeals,
  getDeal,
  moveDealStage,
  listContacts,
  listOrganizations,
  listActivities,
  listConversations,
  listIntegrations,
  getIntegration,
  upsertIntegration,
  appendAudit,
  // M1.5 v0.5 — surfaces the v0.5 UI consumes
  listSequences, getSequence, createSequence, updateSequence, deleteSequence,
  listSequenceEnrollments, enrollContactsInSequence,
  listInboxForEntity, findContactsForEnrich, writeContactEnrichment
} from "./tube-db.js";
import {
  runConnectorHealth,
  runConnectorPull,
  runConnectorPush,
  receiveConnectorWebhook
} from "./sync.js";
import { getTubeConnector, TUBE_CONNECTORS } from "./registry.js";

function hasCrmApp(db, user) {
  if (user.role === "Owner") return true;
  if (Array.isArray(user.apps) && user.apps.includes("crm")) return true;
  return Boolean(db.prepare(`
    SELECT 1
    FROM app_assignments
    WHERE org_id = ? AND role = ? AND app_id = 'crm' AND enabled = 1
  `).get(user.org_id, user.role));
}

function requireCrmApp(db, user) {
  if (!user) {
    const err = new Error("Unauthorized");
    err.statusCode = 401;
    throw err;
  }
  if (!hasCrmApp(db, user)) {
    const err = new Error("CRM module access required");
    err.statusCode = 403;
    throw err;
  }
}

function normalizeConfig(input) {
  if (!input || typeof input !== "object") return {};
  const out = {};
  for (const [key, value] of Object.entries(input)) {
    if (typeof value === "string") out[key] = value.trim();
    else if (typeof value === "number" || typeof value === "boolean") out[key] = value;
  }
  return out;
}

function hashSecret(value) {
  if (!value) return { hash: null, fingerprint: null };
  const hash = crypto.createHash("sha256")
    .update(String(value))
    .digest("hex");
  return { hash, fingerprint: hash.slice(0, 12) };
}

export function mountTubeRoutes(app, { db }) {
  // ─── Tubes & deals ────────────────────────────────────────────────────
  app.get("/api/crm/tube", async (request) => {
    const user = await app.auth(request);
    requireCrmApp(db, user);
    const tubeId = ensureDefaultTube(db, user.org_id);
    const tubes = listTubes(db, user.org_id);
    return { tubes, defaultTubeId: tubeId };
  });

  app.get("/api/crm/tube/deals", async (request) => {
    const user = await app.auth(request);
    requireCrmApp(db, user);
    return { deals: listDeals(db, user.org_id, request.query || {}) };
  });

  app.get("/api/crm/tube/deals/:id", async (request) => {
    const user = await app.auth(request);
    requireCrmApp(db, user);
    const deal = getDeal(db, user.org_id, request.params.id);
    if (!deal) {
      const err = new Error("Deal not found");
      err.statusCode = 404;
      throw err;
    }
    return { deal };
  });

  app.post("/api/crm/tube/deals/:id/stage", async (request) => {
    const user = await app.auth(request);
    requireCrmApp(db, user);
    const stageId = (request.body && request.body.stageId) || "";
    if (!stageId) {
      const err = new Error("stageId is required");
      err.statusCode = 400;
      throw err;
    }
    const deal = moveDealStage(db, user.org_id, request.params.id, stageId);
    appendAudit(db, user.org_id, {
      actor_user_id: user.id,
      action: "deal.stage.move",
      target_type: "deal",
      target_id: request.params.id,
      payload: { stageId }
    });
    return { ok: true, deal };
  });

  // ─── Contacts / orgs / activities / conversations ────────────────────────
  app.get("/api/crm/tube/contacts", async (request) => {
    const user = await app.auth(request);
    requireCrmApp(db, user);
    return { contacts: listContacts(db, user.org_id, request.query || {}) };
  });

  app.get("/api/crm/tube/organizations", async (request) => {
    const user = await app.auth(request);
    requireCrmApp(db, user);
    return { organizations: listOrganizations(db, user.org_id, request.query || {}) };
  });

  app.get("/api/crm/tube/activities", async (request) => {
    const user = await app.auth(request);
    requireCrmApp(db, user);
    return { activities: listActivities(db, user.org_id, request.query || {}) };
  });

  app.get("/api/crm/tube/conversations", async (request) => {
    const user = await app.auth(request);
    requireCrmApp(db, user);
    return { conversations: listConversations(db, user.org_id, request.query || {}) };
  });

  // ─── Integrations (the 10 cards) ──────────────────────────────────────────
  app.get("/api/crm/tube/integrations", async (request) => {
    const user = await app.auth(request);
    requireCrmApp(db, user);
    const rows = listIntegrations(db, user.org_id);
    const byKey = new Map(rows.map(r => [r.connector_key, r]));
    const connectors = TUBE_CONNECTORS.map(def => {
      const row = byKey.get(def.key);
      return {
        key: def.key,
        displayName: def.displayName,
        category: def.category,
        provider: def.provider,
        authType: def.authType,
        description: def.description,
        capabilities: def.capabilities,
        dataBoundary: def.dataBoundary,
        hostAllowlist: def.hostAllowlist,
        status: row ? row.status : "planned",
        environment: row ? row.environment : "sandbox",
        lastHealthStatus: row ? row.last_health_status : null,
        lastHealthAt: row ? row.last_health_at : null,
        lastHealthLatency: row ? row.last_health_latency : null,
        lastSyncAt: row ? row.last_sync_at : null
      };
    });
    return { connectors };
  });

  app.post("/api/crm/tube/integrations/:key/configure", async (request) => {
    const user = await app.auth(request);
    requireCrmApp(db, user);
    const def = getTubeConnector(request.params.key);
    if (!def) {
      const err = new Error("Unknown integration");
      err.statusCode = 404;
      throw err;
    }
    const body = request.body || {};
    const config = normalizeConfig(body.config);
    const secretField = body.secret;
    const { hash, fingerprint } = hashSecret(secretField);
    const integration = upsertIntegration(db, user.org_id, {
      connector_key: def.key,
      display_name: def.displayName,
      status: "sandbox",
      environment: body.environment || "sandbox",
      auth_type: def.authType,
      config,
      secret_hash: hash,
      secret_fingerprint: fingerprint,
      scopes: def.capabilities,
      capabilities: def.capabilities
    });
    appendAudit(db, user.org_id, {
      actor_user_id: user.id,
      action: "integration.configure",
      target_type: "integration",
      target_id: integration.id,
      payload: { connectorKey: def.key, environment: integration.environment }
    });
    return { ok: true, integration: { ...integration, secret_hash: undefined } };
  });

  app.post("/api/crm/tube/integrations/:key/health-check", async (request) => {
    const user = await app.auth(request);
    requireCrmApp(db, user);
    const def = getTubeConnector(request.params.key);
    if (!def) {
      const err = new Error("Unknown integration");
      err.statusCode = 404;
      throw err;
    }
    const row = getIntegration(db, user.org_id, def.key);
    const config = row ? normalizeConfig(JSON.parse(row.config || "{}")) : normalizeConfig((request.body || {}).config);
    const check = await runConnectorHealth(db, user.org_id, def.key, config);
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE tube_integrations
      SET last_health_status = ?, last_health_at = ?, last_health_latency = ?, updated_at = ?
      WHERE org_id = ? AND connector_key = ?
    `).run(check.ok ? "ok" : "error", now, check.latencyMs || null, now, user.org_id, def.key);
    return { ok: true, check };
  });

  app.post("/api/crm/tube/integrations/:key/sync", async (request) => {
    const user = await app.auth(request);
    requireCrmApp(db, user);
    const def = getTubeConnector(request.params.key);
    if (!def) {
      const err = new Error("Unknown integration");
      err.statusCode = 404;
      throw err;
    }
    const row = getIntegration(db, user.org_id, def.key);
    const config = row ? normalizeConfig(JSON.parse(row.config || "{}")) : {};
    const result = await runConnectorPull(db, user.org_id, def.key, {
      since: (request.body && request.body.since) || null,
      cursor: row ? row.last_sync_cursor : null,
      config
    });
    const now = new Date().toISOString();
    if (row) {
      db.prepare(`
        UPDATE tube_integrations SET last_sync_at = ?, last_sync_cursor = ?, updated_at = ?
        WHERE org_id = ? AND id = ?
      `).run(now, result.nextCursor || null, now, user.org_id, row.id);
    }
    appendAudit(db, user.org_id, {
      actor_user_id: user.id,
      action: "integration.sync.pull",
      target_type: "integration",
      target_id: row ? row.id : def.key,
      payload: { connectorKey: def.key, rowsProcessed: result.rowsProcessed, status: result.status }
    });
    return { ok: true, result };
  });

  app.post("/api/crm/tube/integrations/:key/push", async (request) => {
    const user = await app.auth(request);
    requireCrmApp(db, user);
    const def = getTubeConnector(request.params.key);
    if (!def) {
      const err = new Error("Unknown integration");
      err.statusCode = 404;
      throw err;
    }
    const body = request.body || {};
    if (!body.action) {
      const err = new Error("action is required");
      err.statusCode = 400;
      throw err;
    }
    const row = getIntegration(db, user.org_id, def.key);
    const config = row ? normalizeConfig(JSON.parse(row.config || "{}")) : {};
    const result = await runConnectorPush(db, user.org_id, def.key, {
      action: body.action,
      entity: body.entity || {},
      config
    });
    appendAudit(db, user.org_id, {
      actor_user_id: user.id,
      action: "integration.sync.push",
      target_type: "integration",
      target_id: row ? row.id : def.key,
      payload: { connectorKey: def.key, action: body.action, status: result.status }
    });
    return { ok: true, result };
  });

  // ─── v0.5 surfaces ─────────────────────────────────────────────────────────

  /** GET /api/crm/tube/inbox?entityType=tube_deal&entityId=...&limit=20
   *  Returns the union of activities + conversations tagged with
   *  the given entity. The DealsBoard drawer consumes this. */
  app.get("/api/crm/tube/inbox", async (request) => {
    const user = await app.auth(request);
    requireCrmApp(db, user);
    const q = request.query || {};
    const entityType = String(q.entityType || "");
    const id = String(q.id || q.entityId || "");
    if (!entityType || !id) {
      const err = new Error("entityType and id are required");
      err.statusCode = 400;
      throw err;
    }
    if (entityType !== "tube_deal" && entityType !== "tube_contact") {
      const err = new Error(`Unsupported entityType: ${entityType}`);
      err.statusCode = 400;
      throw err;
    }
    const messages = listInboxForEntity(db, user.org_id, {
      entityType, id, limit: q.limit
    });
    return { messages };
  });

  /** POST /api/crm/tube/contacts/enrich
   *  Body: { contactIds: [...] }
   *  Runs the configured enrichment provider against each contact
   *  and writes the result back to tube_contacts.enrichment.
   *  Defaults to apollo.contact.enrich; falls back to surfe. */
  app.post("/api/crm/tube/contacts/enrich", async (request) => {
    const user = await app.auth(request);
    requireCrmApp(db, user);
    const body = request.body || {};
    const ids = Array.isArray(body.contactIds) ? body.contactIds.filter(s => typeof s === "string" && s.length > 0) : [];
    if (ids.length === 0) {
      const err = new Error("contactIds must be a non-empty array");
      err.statusCode = 400;
      throw err;
    }
    const rows = findContactsForEnrich(db, user.org_id, ids);
    if (rows.length === 0) {
      return { ok: true, enriched: 0, skipped: ids.length, results: [] };
    }
    // Pick the first configured enrichment connector for this org
    // in priority order: apollo -> surfe -> pixxi.
    const priorities = ["apollo", "surfe", "pixxi"];
    const intRows = listIntegrations(db, user.org_id);
    const byKey = new Map(intRows.map(r => [r.connector_key, r]));
    const chosen = priorities.find(k => byKey.has(k) && (byKey.get(k).status === "connected" || byKey.get(k).status === "configured"))
      || (intRows.find(r => ["apollo", "surfe", "pixxi"].includes(r.connector_key))?.connector_key);
    if (!chosen) {
      const err = new Error("No enrichment connector configured (need apollo, surfe, or pixxi)");
      err.statusCode = 412;
      throw err;
    }
    const intRow = byKey.get(chosen);
    const config = intRow ? JSON.parse(intRow.config || "{}") : {};
    const results = [];
    let enriched = 0;
    let failed = 0;
    for (const row of rows) {
      try {
        const result = await runConnectorPush(db, user.org_id, chosen, {
          action: chosen === "surfe" ? "contact.enrich" : "contact.enrich",
          entity: row,
          config
        });
        if (result && result.payload) {
          writeContactEnrichment(db, user.org_id, row.id, result.payload);
          enriched += 1;
          results.push({ id: row.id, status: "ok" });
        } else {
          results.push({ id: row.id, status: "no-payload" });
        }
      } catch (err) {
        failed += 1;
        results.push({ id: row.id, status: "error", error: String(err && err.message || err) });
      }
    }
    appendAudit(db, user.org_id, {
      actor_user_id: user.id,
      action: "contact.bulk.enrich",
      target_type: "contact",
      target_id: null,
      payload: { connector: chosen, requested: ids.length, enriched, failed }
    });
    return { ok: true, enriched, failed, skipped: ids.length - rows.length, connector: chosen, results };
  });

  /** POST /api/crm/tube/sequences/enroll
   *  Body: { sequenceId, contactIds: [...] } */
  app.post("/api/crm/tube/sequences/enroll", async (request) => {
    const user = await app.auth(request);
    requireCrmApp(db, user);
    const body = request.body || {};
    const sequenceId = String(body.sequenceId || "");
    const ids = Array.isArray(body.contactIds) ? body.contactIds.filter(s => typeof s === "string" && s.length > 0) : [];
    if (!sequenceId || ids.length === 0) {
      const err = new Error("sequenceId and a non-empty contactIds are required");
      err.statusCode = 400;
      throw err;
    }
    const seq = getSequence(db, user.org_id, sequenceId);
    if (!seq) {
      const err = new Error("Sequence not found");
      err.statusCode = 404;
      throw err;
    }
    const n = enrollContactsInSequence(db, user.org_id, sequenceId, ids);
    appendAudit(db, user.org_id, {
      actor_user_id: user.id,
      action: "sequence.enroll",
      target_type: "sequence",
      target_id: sequenceId,
      payload: { requested: ids.length, enrolled: n }
    });
    return { ok: true, enrolled: n, requested: ids.length };
  });

  /** GET /api/crm/tube/sequences */
  app.get("/api/crm/tube/sequences", async (request) => {
    const user = await app.auth(request);
    requireCrmApp(db, user);
    return { sequences: listSequences(db, user.org_id) };
  });

  /** POST /api/crm/tube/sequences
   *  Body: { name, description?, steps: [...], isActive? } */
  app.post("/api/crm/tube/sequences", async (request) => {
    const user = await app.auth(request);
    requireCrmApp(db, user);
    const body = request.body || {};
    if (!body.name || typeof body.name !== "string") {
      const err = new Error("name is required");
      err.statusCode = 400;
      throw err;
    }
    const seq = createSequence(db, user.org_id, {
      name: body.name,
      description: body.description,
      steps: Array.isArray(body.steps) ? body.steps : [],
      isActive: !!body.isActive,
      integration_key: body.integrationKey || body.integration_key || null
    });
    appendAudit(db, user.org_id, {
      actor_user_id: user.id,
      action: "sequence.create",
      target_type: "sequence",
      target_id: seq.id,
      payload: { name: seq.name }
    });
    return { ok: true, sequence: seq };
  });

  /** GET /api/crm/tube/sequences/:id */
  app.get("/api/crm/tube/sequences/:id", async (request) => {
    const user = await app.auth(request);
    requireCrmApp(db, user);
    const seq = getSequence(db, user.org_id, request.params.id);
    if (!seq) {
      const err = new Error("Sequence not found");
      err.statusCode = 404;
      throw err;
    }
    const enrollments = listSequenceEnrollments(db, user.org_id, request.params.id);
    return { sequence: seq, enrollments };
  });

  /** PUT /api/crm/tube/sequences/:id
   *  Body: partial sequence — name, description, steps, isActive, integrationKey */
  app.put("/api/crm/tube/sequences/:id", async (request) => {
    const user = await app.auth(request);
    requireCrmApp(db, user);
    const body = request.body || {};
    const next = updateSequence(db, user.org_id, request.params.id, {
      name: body.name,
      description: body.description,
      steps: body.steps,
      isActive: body.isActive,
      integration_key: body.integrationKey || body.integration_key
    });
    if (!next) {
      const err = new Error("Sequence not found");
      err.statusCode = 404;
      throw err;
    }
    appendAudit(db, user.org_id, {
      actor_user_id: user.id,
      action: "sequence.update",
      target_type: "sequence",
      target_id: next.id,
      payload: { name: next.name, isActive: next.is_active }
    });
    return { ok: true, sequence: next };
  });

  /** DELETE /api/crm/tube/sequences/:id */
  app.delete("/api/crm/tube/sequences/:id", async (request) => {
    const user = await app.auth(request);
    requireCrmApp(db, user);
    const seq = getSequence(db, user.org_id, request.params.id);
    if (!seq) {
      const err = new Error("Sequence not found");
      err.statusCode = 404;
      throw err;
    }
    deleteSequence(db, user.org_id, request.params.id);
    appendAudit(db, user.org_id, {
      actor_user_id: user.id,
      action: "sequence.delete",
      target_type: "sequence",
      target_id: request.params.id,
      payload: { name: seq.name }
    });
    return { ok: true };
  });

  // ─── Inbound webhooks (per-connector + generic) ──────────────────────────
  app.post("/api/crm/tube/integrations/:key/webhook", async (request) => {
    // No app-level auth — the per-connector shared secret in the headers
    // authenticates the request. (M2 will verify signatures per-tool.)
    const def = getTubeConnector(request.params.key);
    if (!def) {
      const err = new Error("Unknown integration");
      err.statusCode = 404;
      throw err;
    }
    // M1: org is resolved from the integration row. For sandbox we accept the
    // first matching org. Real multi-tenant resolution comes in M2 with the
    // dedicated webhook secret.
    const integration = db.prepare(
      "SELECT * FROM tube_integrations WHERE connector_key = ? ORDER BY created_at LIMIT 1"
    ).get(def.key);
    if (!integration) {
      return { accepted: false, reason: "integration-not-configured" };
    }
    const result = receiveConnectorWebhook(db, integration.org_id, def.key, {
      payload: request.body || {},
      rawBody: request.raw?.body || JSON.stringify(request.body || {}),
      headers: request.headers || {},
      config: JSON.parse(integration.config || "{}")
    });
    if (result.accepted === false && /signature/.test(result.reason || "")) {
      const err = new Error(result.reason);
      err.statusCode = 401;
      throw err;
    }
    return result;
  });

  app.post("/api/crm/tube/events", async (request) => {
    // Generic envelope for Make / Webhook.site / Zapier etc. The body must
    // include { connectorKey, payload, eventType?, eventId? }.
    const body = request.body || {};
    if (!body.connectorKey) {
      const err = new Error("connectorKey is required");
      err.statusCode = 400;
      throw err;
    }
    const def = getTubeConnector(body.connectorKey);
    if (!def) {
      return { accepted: false, reason: `unknown-connector:${body.connectorKey}` };
    }
    const integration = db.prepare(
      "SELECT * FROM tube_integrations WHERE connector_key = ? ORDER BY created_at LIMIT 1"
    ).get(def.key);
    if (!integration) {
      return { accepted: false, reason: "integration-not-configured" };
    }
    const result = receiveConnectorWebhook(db, integration.org_id, def.key, {
      payload: body.payload || body,
      rawBody: request.raw?.body || JSON.stringify(body || {}),
      headers: { "x-generic-event-id": body.eventId || "" },
      config: JSON.parse(integration.config || "{}")
    });
    if (result.accepted === false && /signature/.test(result.reason || "")) {
      const err = new Error(result.reason);
      err.statusCode = 401;
      throw err;
    }
    return result;
  });
}
