// Dexatel — SMS / OTP / Voice API
// M2: real pull. GET /v1/messages (DLR + inbound) -> pipeline_activities.

import { upsertActivity } from "../upsert.js";

const DEFAULT_HOST = "https://api.dexatel.com";

async function* dexatelListMessages(apiToken, { cursor, limit = 100 } = {}) {
  const qs = new URLSearchParams();
  qs.set("limit", String(limit));
  if (cursor) qs.set("cursor", cursor);
  const res = await fetch(`${DEFAULT_HOST}/v1/messages?${qs.toString()}`, {
    method: "GET",
    headers: { "Dexatel-Token": apiToken }
  });
  if (!res.ok) {
    const err = new Error(`dexatel-messages http-${res.status}`);
    err.statusCode = res.status;
    throw err;
  }
  const body = await res.json();
  const items = Array.isArray(body.data) ? body.data : (Array.isArray(body.messages) ? body.messages : []);
  for (const item of items) yield item;
  const next = body.next_cursor || body.cursor;
  if (next) yield* dexatelListMessages(apiToken, { cursor: next, limit });
}

const dexatel = {
  key: "dexatel",
  displayName: "Dexatel",
  category: "Messaging",
  provider: "Dexatel",
  authType: "api-token",
  description: "Send transactional SMS, OTP, and voice notifications; capture inbound replies and DLR state.",
  capabilities: ["sms.send", "otp.send", "voice.send", "message.list"],
  dataBoundary:
    "A1 stores message references, DLR state, and the provider message id. The actual message content is kept locally only when the operator opts in (default: opt-out to honour data sovereignty).",
  rebuildPolicy: "external-provider-boundary",
  hostAllowlist: "api.dexatel.com",
  docs: ["./dexatel.md"],

  pull: async function* dexatelPull({ config, db, orgId }) {
    const apiToken = (config && config.apiToken) || "";
    if (!apiToken) return;
    for await (const message of dexatelListMessages(apiToken)) {
      const row = mapDexatelMessage(orgId, message);
      if (!row) continue;
      const id = upsertActivity(db, orgId, row);
      yield { kind: "activity", id };
    }
  },

  push: async function dexatelPush({ action, entity, config }) {
    const apiToken = (config && config.apiToken) || "";
    if (!apiToken) {
      const err = new Error("Dexatel: missing API token");
      err.statusCode = 401;
      throw err;
    }
    if (action === "sms.send") {
      const res = await fetch(`${DEFAULT_HOST}/v1/send/sms`, {
        method: "POST",
        headers: { "content-type": "application/json", "Dexatel-Token": apiToken },
        body: JSON.stringify({ to: entity.to, body: entity.body, from: entity.from })
      });
      if (!res.ok) {
        const err = new Error(`dexatel-sms-send http-${res.status}`);
        err.statusCode = res.status;
        throw err;
      }
      const body = await res.json();
      return { providerId: body.id || body.message_id || null, status: "ok" };
    }
    if (action === "otp.send") {
      const res = await fetch(`${DEFAULT_HOST}/v1/send/otp`, {
        method: "POST",
        headers: { "content-type": "application/json", "Dexatel-Token": apiToken },
        body: JSON.stringify({ to: entity.to, channel: entity.channel || "sms", length: entity.length || 6 })
      });
      if (!res.ok) {
        const err = new Error(`dexatel-otp-send http-${res.status}`);
        err.statusCode = res.status;
        throw err;
      }
      const body = await res.json();
      return { providerId: body.id || null, status: "ok" };
    }
    if (action === "voice.send") {
      const res = await fetch(`${DEFAULT_HOST}/v1/send/voice`, {
        method: "POST",
        headers: { "content-type": "application/json", "Dexatel-Token": apiToken },
        body: JSON.stringify({ to: entity.to, tts: entity.tts })
      });
      if (!res.ok) {
        const err = new Error(`dexatel-voice-send http-${res.status}`);
        err.statusCode = res.status;
        throw err;
      }
      const body = await res.json();
      return { providerId: body.id || null, status: "ok" };
    }
    const err = new Error(`Dexatel: unsupported action "${action}"`);
    err.statusCode = 400;
    throw err;
  },

  /**
   * M2: verify Dexatel's HMAC-SHA256 signature on the webhook body using the
   * per-integration shared secret. Header is `x-dexatel-signature`.
   */
  handleWebhook: async function dexatelWebhook({ payload, headers, config }) {
    const eventType = (payload && (payload.event || payload.type)) || "unknown";
    const sig = (headers && (headers["x-dexatel-signature"] || headers["X-Dexatel-Signature"])) || "";
    const secret = (config && config.webhookSecret) || "";
    let signatureVerified = false;
    if (sig && secret) {
      const crypto = require("node:crypto");
      const expected = crypto.createHmac("sha256", secret).update(JSON.stringify(payload || {})).digest("hex");
      signatureVerified = expected === sig;
    }
    return { accepted: true, eventType, signatureVerified };
  },

  healthCheck: async function dexatelHealth({ config, fetchImpl = globalThis.fetch }) {
    const token = (config && config.apiToken) || "";
    if (!token) return { ok: false, latencyMs: 0, error: "missing-credentials" };
    const start = Date.now();
    try {
      const res = await fetchImpl(`${DEFAULT_HOST}/v1/balance`, {
        method: "GET",
        headers: { "Dexatel-Token": token }
      });
      const latencyMs = Date.now() - start;
      if (!res.ok) return { ok: false, latencyMs, error: `dexatel-http-${res.status}` };
      const body = await res.json().catch(() => ({}));
      return { ok: true, latencyMs, scopes: ["messages.write"], plan: body.currency || null };
    } catch (error) {
      return { ok: false, latencyMs: Date.now() - start, error: String(error && error.message || error) };
    }
  }
};

function mapDexatelMessage(orgId, message) {
  const externalId = String(message.id || message.message_id || "");
  if (!externalId) return null;
  const direction = (message.direction || "").toLowerCase() === "outbound" || (message.direction || "").toLowerCase() === "outgoing"
    ? "outbound" : "inbound";
  return {
    kind: "sms",
    direction,
    subject: null,
    body: null,                            // operator opt-in only
    status: message.status || "completed",
    integration_key: "dexatel",
    external_id: externalId,
    occurred_at: message.sent_at || message.created_at || message.received_at || new Date().toISOString()
  };
}

export default dexatel;
