// Instantly — cold email outreach automation
// M1 stub.
//
// Auth:   API key (Bearer).
// Hosts:  api.instantly.ai
// Docs:   https://developer.instantly.ai/
//
// Pull (M2):
//   - GET /v1/campaigns           -> pipeline_sequences
//   - GET /v1/campaigns/{id}/replies -> pipeline_activities (kind=email, direction=inbound)
//   - GET /v1/accounts/warmup     -> health / warmup state
//
// Push (M3):
//   - campaign.enroll
//   - lead.status.set
//
// Webhook (M2): Instantly posts reply / lead-status events.

const DEFAULT_HOST = "https://api.instantly.ai";

const instantly = {
  key: "instantly",
  displayName: "Instantly",
  category: "Outreach",
  provider: "Instantly.ai",
  authType: "api-key",
  description: "Cold email outreach at scale — campaigns, warmup, reply detection, and reply landing on the deal timeline.",
  capabilities: [
    "campaign.enroll",
    "lead.status.set",
    "campaign.list",
    "reply.list"
  ],
  dataBoundary:
    "A1 stores campaign definitions, enrollment state, and reply activity references. Email bodies stay on Instantly unless the operator explicitly opts in to mirror them locally.",
  rebuildPolicy: "external-provider-boundary",
  hostAllowlist: "api.instantly.ai",
  docs: ["./instantly.md"],

  pull: async function* instantlyPull({ since }) {
    if (typeof since === "undefined") return;
    return;
  },

  push: async function instantlyPush({ action }) {
    if (action !== "campaign.enroll" && action !== "lead.status.set") {
      const err = new Error(`Instantly: unsupported action "${action}"`);
      err.statusCode = 400;
      throw err;
    }
    return { providerId: null, status: "not-implemented-yet" };
  },

  handleWebhook: async function instantlyWebhook({ payload }) {
    const eventType = (payload && (payload.event_type || payload.event)) || "unknown";
    return { accepted: true, eventType };
  },

  /** GET /v1/campaigns?limit=1 — validates the API key. */
  healthCheck: async function instantlyHealth({ config, fetchImpl = globalThis.fetch }) {
    const apiKey = (config && config.apiKey) || "";
    if (!apiKey) return { ok: false, latencyMs: 0, error: "missing-credentials" };
    const start = Date.now();
    try {
      const res = await fetchImpl(`${DEFAULT_HOST}/v1/campaigns?limit=1`, {
        method: "GET",
        headers: { Authorization: `Bearer ${apiKey}` }
      });
      const latencyMs = Date.now() - start;
      if (!res.ok) return { ok: false, latencyMs, error: `instantly-http-${res.status}` };
      return { ok: true, latencyMs, scopes: ["campaigns.read", "leads.write"] };
    } catch (error) {
      return { ok: false, latencyMs: Date.now() - start, error: String(error && error.message || error) };
    }
  }
};

export default instantly;
