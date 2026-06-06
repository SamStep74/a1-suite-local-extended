// Dexatel — SMS / OTP / Voice API
// M1 stub.
//
// Auth:   API token in `Dexatel-Token` header.
// Hosts:  api.dexatel.com
// Docs:   https://developer.dexatel.com/
//
// Pull (M2):
//   - GET /v1/messages          -> DLR / inbound SMS -> pipeline_activities
//   - GET /v1/balance          -> quota display in the card
//
// Push (M3):
//   - sms.send
//   - otp.send
//   - voice.send
//
// Webhook (M2): Dexatel posts DLR + inbound SMS to a configured URL with
// an HMAC-SHA256 signature we verify per the Dexatel docs.

const DEFAULT_HOST = "https://api.dexatel.com";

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

  pull: async function* dexatelPull({ since }) {
    if (typeof since === "undefined") return;
    return;
  },

  push: async function dexatelPush({ action }) {
    if (!["sms.send", "otp.send", "voice.send"].includes(action)) {
      const err = new Error(`Dexatel: unsupported action "${action}"`);
      err.statusCode = 400;
      throw err;
    }
    return { providerId: null, status: "not-implemented-yet" };
  },

  /** Verify HMAC-SHA256 of the body using the per-integration secret. */
  handleWebhook: async function dexatelWebhook({ payload, headers, config }) {
    const eventType = payload && (payload.event || payload.type) || "unknown";
    return { accepted: true, eventType, signatureVerified: false };
  },

  /** GET /v1/balance — confirms the token works and reports quota. */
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

export default dexatel;
