// Apollo — sales intelligence & lead enrichment
// M1 stub: returns no rows, healthCheck pings the public endpoint.
//
// Auth:   API key in `x-api-key` header (or `api_key` query for OAuth apps)
// Hosts:  api.apollo.io  ·  app.apollo.io
// Docs:   https://apolloio.github.io/apollo-api-docs/
//
// Pull (M2):
//   - POST /v1/people/search      -> pipeline_contacts
//   - POST /v1/organizations/search -> pipeline_organizations
//   - POST /v1/people/match       -> single contact enrich
//
// Push (M3):
//   - contact.enrich  (one-shot enrich by email / linkedin)
//   - contact.search  (provider search from inside the Pipeline)
//
// Webhook (M2): Apollo does not provide webhooks natively. We poll.

const DEFAULT_HOST = "https://api.apollo.io";

const apollo = {
  key: "apollo",
  displayName: "Apollo",
  category: "Lead intelligence",
  provider: "Apollo.io",
  authType: "api-key",
  description: "Enrich contacts and companies with emails, phones, job titles, and seniority.",
  capabilities: [
    "contact.enrich",
    "contact.search",
    "company.enrich",
    "company.search"
  ],
  dataBoundary:
    "A1 stores contact / company rows locally; Apollo remains the source for enrichment data. Only external ids and a payload fingerprint are kept on the integration row.",
  rebuildPolicy: "external-provider-boundary",
  hostAllowlist: "api.apollo.io",
  docs: ["./apollo.md"],

  /**
   * M1: stub. M2: paginated /v1/people/search & /v1/organizations/search.
   */
  pull: async function* apolloPull({ since, cursor, config, db, orgId }) {
    // Yield zero rows in M1. M2 will iterate Apollo cursor pages and upsert
    // into pipeline_contacts / pipeline_organizations.
    if (typeof since === "undefined") {
      // first pull — no-op until M2
      return;
    }
    return;
  },

  /** M3: contact.enrich / contact.search / company.enrich / company.search. */
  push: async function apolloPush({ action, entity, config }) {
    if (action !== "contact.enrich" && action !== "contact.search" && action !== "company.enrich" && action !== "company.search") {
      const err = new Error(`Apollo: unsupported action "${action}"`);
      err.statusCode = 400;
      throw err;
    }
    return { providerId: null, status: "not-implemented-yet" };
  },

  /** Apollo has no inbound webhooks; this is a defensive no-op. */
  handleWebhook: async function apolloWebhook({ payload }) {
    return { accepted: false, reason: "apollo-has-no-webhooks" };
  },

  /** Cheap ping: GET /v1/auth/health (returns { healthy: true }) */
  healthCheck: async function apolloHealth({ config, fetchImpl = globalThis.fetch }) {
    const apiKey = (config && config.apiKey) || "";
    const start = Date.now();
    try {
      const res = await fetchImpl(`${DEFAULT_HOST}/v1/auth/health`, {
        method: "GET",
        headers: apiKey ? { "x-api-key": apiKey } : {}
      });
      const latencyMs = Date.now() - start;
      if (!res.ok) {
        return { ok: false, latencyMs, error: `apollo-http-${res.status}` };
      }
      const body = await res.json().catch(() => ({}));
      return { ok: !!body.healthy, latencyMs, scopes: [], plan: body.plan || null };
    } catch (error) {
      return { ok: false, latencyMs: Date.now() - start, error: String(error && error.message || error) };
    }
  }
};

export default apollo;
