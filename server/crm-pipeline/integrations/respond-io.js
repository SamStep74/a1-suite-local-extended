// respond.io — omnichannel messaging inbox
// M1 stub.
//
// Auth:   API key (Bearer).
// Hosts:  api.respond.io  ·  webhooks.respond.io
// Docs:   https://docs.respond.io/
//
// Pull (M2):
//   - GET /v1/contact       -> pipeline_contacts (channel mapping)
//   - GET /v1/conversation  -> pipeline_conversations
//   - GET /v1/message       -> pipeline_messages
//
// Push (M3):
//   - message.send (only with an approved template; free-form replies
//     require an operator-approval gate the same way whatsapp-business does
//     in the base suite)
//
// Webhook (M2): respond.io posts message.created / message.updated events
// to a configured URL.

const DEFAULT_HOST = "https://api.respond.io/v1";

const respondIo = {
  key: "respond-io",
  displayName: "respond.io",
  category: "Messaging",
  provider: "respond.io",
  authType: "api-key",
  description: "Two-way WhatsApp, Messenger, Instagram, and Telegram conversations in one unified inbox.",
  capabilities: [
    "message.send",
    "conversation.list",
    "message.list",
    "contact.upsert"
  ],
  dataBoundary:
    "A1 stores conversation/message references and delivery state. The channel (WhatsApp, Messenger, etc.) remains on respond.io; we never proxy media bytes.",
  rebuildPolicy: "external-provider-boundary",
  hostAllowlist: "api.respond.io",
  docs: ["./respond-io.md"],

  pull: async function* respondIoPull({ since }) {
    if (typeof since === "undefined") return;
    return;
  },

  push: async function respondIoPush({ action }) {
    if (action !== "message.send" && action !== "contact.upsert") {
      const err = new Error(`respond.io: unsupported action "${action}"`);
      err.statusCode = 400;
      throw err;
    }
    return { providerId: null, status: "not-implemented-yet" };
  },

  handleWebhook: async function respondIoWebhook({ payload }) {
    const eventType = payload && (payload.event || payload.type) || "unknown";
    return { accepted: true, eventType };
  },

  /** GET /workspace — confirms the API key & returns workspace info. */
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
