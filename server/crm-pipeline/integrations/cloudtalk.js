// CloudTalk — cloud call center / VoIP with native CRM bridges
// M1 stub.
//
// Auth:   API access key + API access secret (Basic auth or Bearer).
// Hosts:  my.cloudtalk.cz  ·  api.cloudtalk.io  ·  api.cloudtalk.com
// Docs:   https://developers.cloudtalk.com/
//
// Pull (M2):
//   - GET /v1/Calls             -> pipeline_activities (kind=call)
//   - GET /v1/Recordings/{id}   -> recording_url + transcript
//   - GET /v1/Contacts          -> pipeline_contacts (cloudtalk mirror, optional)
//
// Push (M3):
//   - call.start  (click-to-call from a deal drawer)
//   - contact.upsert
//
// Webhook (M2): CloudTalk posts call.finished / call.missed / call.recording.ready
// events to a configured URL. We accept them on the shared webhook endpoint.

const DEFAULT_HOST = "https://my.cloudtalk.cz/api";

const cloudtalk = {
  key: "cloudtalk",
  displayName: "CloudTalk",
  category: "Calling",
  provider: "CloudTalk",
  authType: "api-token",
  description: "Log calls and recordings against contacts and deals; click-to-call from the deal drawer.",
  capabilities: ["call.start", "call.list", "recording.fetch", "contact.upsert"],
  dataBoundary:
    "A1 stores call metadata, transcript references, and the external call id; recordings remain on CloudTalk's storage. Only the public recording URL is stored (no media bytes).",
  rebuildPolicy: "external-provider-boundary",
  hostAllowlist: "my.cloudtalk.cz,api.cloudtalk.io",
  docs: ["./cloudtalk.md"],

  pull: async function* cloudtalkPull({ since, cursor }) {
    if (typeof since === "undefined") return;
    return;
  },

  push: async function cloudtalkPush({ action }) {
    if (action !== "call.start" && action !== "contact.upsert" && action !== "recording.fetch") {
      const err = new Error(`CloudTalk: unsupported action "${action}"`);
      err.statusCode = 400;
      throw err;
    }
    return { providerId: null, status: "not-implemented-yet" };
  },

  /** CloudTalk webhook envelope: { event, data, call_id, agent_id, ... } */
  handleWebhook: async function cloudtalkWebhook({ payload }) {
    const eventType = payload && (payload.event || payload.type) || "unknown";
    return { accepted: true, eventType, dedup: false };
  },

  /** GET /v1/Calls?limit=1 — verifies credentials via a 1-row probe. */
  healthCheck: async function cloudtalkHealth({ config, fetchImpl = globalThis.fetch }) {
    const apiKeyId = (config && config.apiKeyId) || "";
    const apiSecret = (config && config.apiSecret) || "";
    if (!apiKeyId || !apiSecret) {
      return { ok: false, latencyMs: 0, error: "missing-credentials" };
    }
    const auth = Buffer.from(`${apiKeyId}:${apiSecret}`).toString("base64");
    const start = Date.now();
    try {
      const res = await fetchImpl(`${DEFAULT_HOST}/v1/Calls?limit=1`, {
        method: "GET",
        headers: { Authorization: `Basic ${auth}` }
      });
      const latencyMs = Date.now() - start;
      if (!res.ok) return { ok: false, latencyMs, error: `cloudtalk-http-${res.status}` };
      return { ok: true, latencyMs, scopes: ["calls.read"] };
    } catch (error) {
      return { ok: false, latencyMs: Date.now() - start, error: String(error && error.message || error) };
    }
  }
};

export default cloudtalk;
