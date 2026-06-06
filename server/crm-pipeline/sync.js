// A1 CRM Pipeline — sync engine
//
// Runs the same pull / push / webhook / health-check pipeline for all 10
// connectors. Mirrors the existing webhook-delivery + connector-health-check
// patterns in `server/app.js`.

import crypto from "node:crypto";
import { getPipelineConnector } from "./registry.js";

function hashPayload(payload) {
  const canonical = JSON.stringify(payload || {}, Object.keys(payload || {}).sort());
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

/** Run a single connector's health check. */
export async function runConnectorHealth(db, orgId, connectorKey, config) {
  const connector = getPipelineConnector(connectorKey);
  if (!connector) {
    return { ok: false, error: `unknown-connector:${connectorKey}` };
  }
  if (typeof connector.healthCheck !== "function") {
    return { ok: true, latencyMs: 0, scopes: [], note: "no-health-check-declared" };
  }
  const result = await connector.healthCheck({ config, db, orgId });
  return result;
}

/** Pull a batch from a connector. Returns a count + cursor for the next call. */
export async function runConnectorPull(db, orgId, connectorKey, { since, cursor, config }) {
  const connector = getPipelineConnector(connectorKey);
  if (!connector || typeof connector.pull !== "function") {
    return { rowsProcessed: 0, nextCursor: cursor, status: "no-pull-implemented" };
  }
  let rowsProcessed = 0;
  try {
    for await (const row of connector.pull({ since, cursor, config, db, orgId })) {
      // M2+: upsert row into the right pipeline_* table based on connector shape.
      rowsProcessed += 1;
    }
    return { rowsProcessed, nextCursor: cursor, status: "ok" };
  } catch (error) {
    return { rowsProcessed, nextCursor: cursor, status: "error", error: String(error && error.message || error) };
  }
}

/** Push a single action through a connector. */
export async function runConnectorPush(db, orgId, connectorKey, { action, entity, config }) {
  const connector = getPipelineConnector(connectorKey);
  if (!connector || typeof connector.push !== "function") {
    const err = new Error(`Connector ${connectorKey} has no push handler`);
    err.statusCode = 501;
    throw err;
  }
  return connector.push({ action, entity, config, db, orgId });
}

/**
 * Normalize an inbound webhook for the given connector and persist the
 * event row idempotently. Returns { accepted, dedup, eventId, row }.
 */
export function receiveConnectorWebhook(db, orgId, connectorKey, { payload, headers, config }) {
  const connector = getPipelineConnector(connectorKey);
  if (!connector) {
    return { accepted: false, reason: `unknown-connector:${connectorKey}` };
  }
  const integration = db.prepare(
    "SELECT * FROM pipeline integrators WHERE org_id = ? AND connector_key = ?"
  ).get(orgId, connectorKey);
  if (!integration) {
    return { accepted: false, reason: "integration-not-configured" };
  }
  const eventId = (payload && (payload.id || payload.event_id || payload.eventId)) || null;
  const payloadHash = hashPayload(payload);
  // Idempotency check
  const existing = db.prepare(`
    SELECT id FROM pipeline_integration_events
    WHERE org_id = ? AND integration_id = ? AND event_id IS ? AND payload_hash = ?
  `).get(orgId, integration.id, eventId, payloadHash);
  if (existing) {
    return { accepted: true, dedup: true, eventId: existing.id };
  }
  // M2+: call connector.handleWebhook synchronously to normalize
  // For M1 we just store the event with a derived eventType
  const eventType = (payload && (payload.event || payload.type || payload.event_type)) || "unknown";
  const eventRowId = `pipeline-evt-${crypto.randomBytes(8).toString("hex")}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO pipeline_integration_events (
      id, org_id, integration_id, event_id, event_type, payload_hash, payload, received_at, process_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')
  `).run(
    eventRowId, orgId, integration.id,
    eventId, eventType, payloadHash,
    JSON.stringify(payload || {}),
    now
  );
  db.prepare(`
    INSERT INTO pipeline_audit_log (org_id, action, target_type, target_id, payload, occurred_at)
    VALUES (?, 'webhook.received', 'integration', ?, ?, ?)
  `).run(orgId, integration.id, JSON.stringify({ connectorKey, eventType, eventId }), now);
  return { accepted: true, dedup: false, eventId: eventRowId, eventType };
}
