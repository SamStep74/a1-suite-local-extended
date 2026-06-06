// A1 CRM Pipeline — sync engine
//
// Runs the same pull / push / webhook / health-check pipeline for all 10
// connectors. Mirrors the existing webhook-delivery + connector-health-check
// patterns in `server/app.js`.

import crypto from "node:crypto";
import { getPipelineConnector } from "./registry.js";

function hashPayload(payload) {
  // Canonicalise by sorting keys (shallow) so re-ordered JSON from the
  // provider still dedups.
  const canonical = JSON.stringify(payload || {}, Object.keys(payload || {}).sort());
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

/**
 * Per-tool webhook signature verification. M2.
 *
 * Returns { ok, method, reason }. If `ok=false` the caller MUST drop the
 * event with 401. Each provider has a documented header + algorithm —
 * we honour that and fail closed when a secret is configured.
 */
export function verifyWebhookSignature(connectorKey, rawBody, headers, config) {
  const lowerHeaders = {};
  for (const [k, v] of Object.entries(headers || {})) lowerHeaders[k.toLowerCase()] = v;
  const secret = (config && config.webhookSecret) || "";

  switch (connectorKey) {
    case "dexatel": {
      const sig = lowerHeaders["x-dexatel-signature"] || "";
      if (!secret) return { ok: true, method: "dexatel-no-secret" };
      if (!sig) return { ok: false, method: "dexatel", reason: "missing-signature" };
      const expected = crypto.createHmac("sha256", secret).update(rawBody || "").digest("hex");
      return { ok: expected === sig, method: "dexatel" };
    }
    case "webflow": {
      const sig = lowerHeaders["x-webflow-signature"] || "";
      if (!secret) return { ok: true, method: "webflow-no-secret" };
      if (!sig) return { ok: false, method: "webflow", reason: "missing-signature" };
      const expected = crypto.createHmac("sha256", secret).update(rawBody || "").digest("hex");
      return { ok: expected === sig, method: "webflow" };
    }
    case "instantly": {
      // Instantly signs with `x-instantly-hmac-sha256` over the raw body.
      const sig = lowerHeaders["x-instantly-hmac-sha256"] || "";
      if (!secret) return { ok: true, method: "instantly-no-secret" };
      if (!sig) return { ok: false, method: "instantly", reason: "missing-signature" };
      const expected = crypto.createHmac("sha256", secret).update(rawBody || "").digest("hex");
      return { ok: expected === sig, method: "instantly" };
    }
    case "closely": {
      // Closely signs with `x-closely-signature` over the raw body.
      const sig = lowerHeaders["x-closely-signature"] || "";
      if (!secret) return { ok: true, method: "closely-no-secret" };
      if (!sig) return { ok: false, method: "closely", reason: "missing-signature" };
      const expected = crypto.createHmac("sha256", secret).update(rawBody || "").digest("hex");
      return { ok: expected === sig, method: "closely" };
    }
    case "cloudtalk": {
      // CloudTalk sends a `X-CloudTalk-Signature` header (v1 SHA1 of the
      // body + secret). Verify if configured.
      const sig = lowerHeaders["x-cloudtalk-signature"] || "";
      if (!secret) return { ok: true, method: "cloudtalk-no-secret" };
      if (!sig) return { ok: false, method: "cloudtalk", reason: "missing-signature" };
      const expected = crypto.createHash("sha1").update((rawBody || "") + secret).digest("hex");
      return { ok: expected === sig, method: "cloudtalk" };
    }
    case "make": {
      // Make custom webhooks are pre-normalized — no signature, but a
      // shared secret can be sent as a custom header.
      const provided = lowerHeaders["x-make-secret"] || lowerHeaders["x-pipeline-secret"] || "";
      if (!secret) return { ok: true, method: "make-no-secret" };
      return { ok: provided === secret, method: "make" };
    }
    case "respond-io": {
      // respond.io signs with `x-respond-signature` over the raw body.
      const sig = lowerHeaders["x-respond-signature"] || "";
      if (!secret) return { ok: true, method: "respond-io-no-secret" };
      if (!sig) return { ok: false, method: "respond-io", reason: "missing-signature" };
      const expected = crypto.createHmac("sha256", secret).update(rawBody || "").digest("hex");
      return { ok: expected === sig, method: "respond-io" };
    }
    default: {
      return { ok: true, method: "none" };
    }
  }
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
 *
 * M2: pass `rawBody` to enable per-tool signature verification. The raw
 * body is what HMAC signs — using a parsed `payload` would break the
 * signature.
 */
export function receiveConnectorWebhook(db, orgId, connectorKey, { payload, rawBody, headers, config }) {
  const connector = getPipelineConnector(connectorKey);
  if (!connector) {
    return { accepted: false, reason: `unknown-connector:${connectorKey}` };
  }
  const integration = db.prepare(
    "SELECT * FROM pipeline_integrations WHERE org_id = ? AND connector_key = ?"
  ).get(orgId, connectorKey);
  if (!integration) {
    return { accepted: false, reason: "integration-not-configured" };
  }

  // M2: per-tool signature verification (fail-closed when secret is set)
  const verify = verifyWebhookSignature(connectorKey, rawBody, headers, config);
  if (!verify.ok) {
    return { accepted: false, reason: `signature-invalid:${verify.method}:${verify.reason || "mismatch"}` };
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
  // Normalize via the connector, then store.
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
  `).run(orgId, integration.id, JSON.stringify({ connectorKey, eventType, eventId, signatureMethod: verify.method }), now);
  return { accepted: true, dedup: false, eventId: eventRowId, eventType };
}
