// Closely — sales pipeline + outreach (tightly integrated with Pipedrive, but
// we treat it as a generic outreach stack: sequences, replies, activities).
// M1 stub.
//
// Auth:   OAuth2 (Authorization Code with refresh token).
// Hosts:  api.closely.com  ·  api.closely.ai
// Docs:   https://developer.closely.com/
//
// Pull (M2):
//   - GET /v1/campaigns              -> pipeline_sequences
//   - GET /v1/activities             -> pipeline_activities (kind=linkedin|email)
//   - GET /v1/replies                -> pipeline_activities (kind=email, direction=inbound)
//
// Push (M3):
//   - sequence.enroll
//   - lead.status.set
//
// Webhook (M2): Closely posts activity / reply events.

const DEFAULT_HOST = "https://api.closely.com/v1";

const closely = {
  key: "closely",
  displayName: "Closely",
  category: "Outreach",
  provider: "Closely",
  authType: "oauth2",
  description: "LinkedIn and email outreach sequences; replies land on the deal activity timeline.",
  capabilities: [
    "sequence.enroll",
    "lead.status.set",
    "campaign.list",
    "activity.list"
  ],
  dataBoundary:
    "A1 stores campaign/sequence definitions, enrollment state, and reply activity references. The actual LinkedIn and email bodies stay on Closely's infrastructure.",
  rebuildPolicy: "external-provider-boundary",
  hostAllowlist: "api.closely.com",
  docs: ["./closely.md"],

  pull: async function* closelyPull({ since }) {
    if (typeof since === "undefined") return;
    return;
  },

  push: async function closelyPush({ action }) {
    if (action !== "sequence.enroll" && action !== "lead.status.set") {
      const err = new Error(`Closely: unsupported action "${action}"`);
      err.statusCode = 400;
      throw err;
    }
    return { providerId: null, status: "not-implemented-yet" };
  },

  handleWebhook: async function closelyWebhook({ payload }) {
    const eventType = (payload && (payload.event || payload.type)) || "unknown";
    return { accepted: true, eventType };
  },

  /** GET /v1/me — validates the OAuth access token. */
  healthCheck: async function closelyHealth({ config, fetchImpl = globalThis.fetch }) {
    const accessToken = (config && config.accessToken) || "";
    if (!accessToken) return { ok: false, latencyMs: 0, error: "missing-credentials" };
    const start = Date.now();
    try {
      const res = await fetchImpl(`${DEFAULT_HOST}/me`, {
        method: "GET",
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      const latencyMs = Date.now() - start;
      if (!res.ok) return { ok: false, latencyMs, error: `closely-http-${res.status}` };
      return { ok: true, latencyMs, scopes: ["campaigns.read", "activities.read"] };
    } catch (error) {
      return { ok: false, latencyMs: Date.now() - start, error: String(error && error.message || error) };
    }
  }
};

export default closely;
