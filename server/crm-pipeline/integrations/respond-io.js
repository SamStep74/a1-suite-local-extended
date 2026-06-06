// respond.io — omnichannel messaging inbox
// M2: real pull. GET /v1/conversation (paginated) and GET /v1/message,
// upserted into pipeline_conversations + pipeline_messages.

import { upsertConversation, upsertMessage } from "../upsert.js";

const DEFAULT_HOST = "https://api.respond.io/v1";

const CHANNEL_MAP = {
  whatsapp: "whatsapp",
  whatsapp_business: "whatsapp",
  messenger: "messenger",
  facebook: "messenger",
  instagram: "instagram",
  telegram: "telegram",
  sms: "sms",
  email: "email"
};

function mapRespondIoConversation(orgId, conv) {
  const externalThreadId = String(conv.id || conv.thread_id || "");
  if (!externalThreadId) return null;
  const channel = CHANNEL_MAP[(conv.channel || conv.messenger_channel || "").toLowerCase()] || "sms";
  return {
    contact_id: null,            // resolved below if a contact exists
    deal_id: null,
    channel,
    integration_key: "respond-io",
    external_thread_id: externalThreadId,
    subject: conv.subject || conv.title || null,
    last_message_at: conv.last_message_at || conv.updated_at || null,
    unread_count: conv.unread_count || 0,
    status: conv.status || "open"
  };
}

function mapRespondIoMessage(orgId, msg, conversationId) {
  return {
    conversation_id: conversationId,
    direction: msg.direction === "incoming" || msg.direction === "inbound" ? "inbound" : "outbound",
    body: msg.message || msg.text || msg.body || null,
    attachments: msg.attachments || null,
    external_id: String(msg.id || msg.message_id || ""),
    sent_at: msg.sent_at || msg.created_at || new Date().toISOString()
  };
}

async function* respondIoListConversations(apiKey, { cursor, limit = 50 } = {}) {
  const qs = new URLSearchParams();
  qs.set("limit", String(limit));
  if (cursor) qs.set("cursor", cursor);
  const res = await fetch(`${DEFAULT_HOST}/conversation.list?${qs.toString()}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${apiKey}` }
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const err = new Error(`respond-io-conversations http-${res.status}: ${text.slice(0, 200)}`);
    err.statusCode = res.status;
    throw err;
  }
  const body = await res.json();
  const items = Array.isArray(body.data) ? body.data : (Array.isArray(body.items) ? body.items : []);
  for (const item of items) yield item;
  const next = body.next_cursor || body.nextCursor;
  if (next) yield* respondIoListConversations(apiKey, { cursor: next, limit });
}

async function* respondIoListMessages(apiKey, conversationId, { cursor, limit = 50 } = {}) {
  const qs = new URLSearchParams();
  qs.set("limit", String(limit));
  qs.set("conversation_id", String(conversationId));
  if (cursor) qs.set("cursor", cursor);
  const res = await fetch(`${DEFAULT_HOST}/message.list?${qs.toString()}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${apiKey}` }
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const err = new Error(`respond-io-messages http-${res.status}: ${text.slice(0, 200)}`);
    err.statusCode = res.status;
    throw err;
  }
  const body = await res.json();
  const items = Array.isArray(body.data) ? body.data : (Array.isArray(body.items) ? body.items : []);
  for (const item of items) yield item;
  const next = body.next_cursor || body.nextCursor;
  if (next) yield* respondIoListMessages(apiKey, conversationId, { cursor: next, limit });
}

const respondIo = {
  key: "respond-io",
  displayName: "respond.io",
  category: "Messaging",
  provider: "respond.io",
  authType: "api-key",
  description: "Two-way WhatsApp, Messenger, Instagram, and Telegram conversations in one unified inbox.",
  capabilities: ["message.send", "conversation.list", "message.list", "contact.upsert"],
  dataBoundary:
    "A1 stores conversation/message references and delivery state. The channel (WhatsApp, Messenger, etc.) remains on respond.io; we never proxy media bytes.",
  rebuildPolicy: "external-provider-boundary",
  hostAllowlist: "api.respond.io",
  docs: ["./respond-io.md"],

  pull: async function* respondIoPull({ config, db, orgId }) {
    const apiKey = (config && config.apiKey) || "";
    if (!apiKey) return;
    for await (const conv of respondIoListConversations(apiKey)) {
      const row = mapRespondIoConversation(orgId, conv);
      if (!row) continue;
      const convId = upsertConversation(db, orgId, row);
      for await (const msg of respondIoListMessages(apiKey, conv.id)) {
        upsertMessage(db, orgId, mapRespondIoMessage(orgId, msg, convId));
      }
      yield { kind: "conversation", id: convId };
    }
  },

  push: async function respondIoPush({ action, entity, config }) {
    const apiKey = (config && config.apiKey) || "";
    if (!apiKey) {
      const err = new Error("respond.io: missing API key");
      err.statusCode = 401;
      throw err;
    }
    if (action === "message.send") {
      const res = await fetch(`${DEFAULT_HOST}/message.send`, {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          channel_id: entity.channel_id,
          contact_id: entity.contact_id,
          message: entity.body,
          template_id: entity.template_id,
          attachments: entity.attachments
        })
      });
      if (!res.ok) {
        const err = new Error(`respond-io-message-send http-${res.status}`);
        err.statusCode = res.status;
        throw err;
      }
      const body = await res.json();
      return { providerId: body.message_id || body.id || null, status: "ok" };
    }
    if (action === "contact.upsert") {
      const res = await fetch(`${DEFAULT_HOST}/contact.upsert`, {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify(entity)
      });
      if (!res.ok) {
        const err = new Error(`respond-io-contact-upsert http-${res.status}`);
        err.statusCode = res.status;
        throw err;
      }
      const body = await res.json();
      return { providerId: body.contact_id || body.id || null, status: "ok" };
    }
    const err = new Error(`respond.io: unsupported action "${action}"`);
    err.statusCode = 400;
    throw err;
  },

  handleWebhook: async function respondIoWebhook({ payload }) {
    const eventType = (payload && (payload.event || payload.type)) || "unknown";
    return { accepted: true, eventType };
  },

  healthCheck: async function respondIoHealth({ config, fetchImpl = globalThis.fetch }) {
    const apiKey = (config && config.apiKey) || "";
    if (!apiKey) return { ok: false, latencyMs: 0, error: "missing-credentials" };
    const start = Date.now();
    try {
      const res = await fetchImpl(`${DEFAULT_HOST}/workspace`, {
        method: "GET",
        headers: { Authorization: `Bearer ${apiKey}` }
      });
      const latencyMs = Date.now() - start;
      if (!res.ok) return { ok: false, latencyMs, error: `respond-io-http-${res.status}` };
      const body = await res.json().catch(() => ({}));
      return { ok: true, latencyMs, scopes: ["messages.read"], plan: body.workspace?.plan || null };
    } catch (error) {
      return { ok: false, latencyMs: Date.now() - start, error: String(error && error.message || error) };
    }
  }
};

export default respondIo;
