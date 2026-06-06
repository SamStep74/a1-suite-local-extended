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
  appendAudit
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
