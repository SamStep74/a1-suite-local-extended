// Surfe — contact enrichment (email/LinkedIn -> phone, title, socials)
// M1 stub.
//
// Auth:   OAuth2 (Authorization Code with refresh token).
// Hosts:  api.surfe.com  ·  api.surfe.io
// Docs:   https://docs.surfe.com/
//
// Pull (M2):
//   - POST /v1/contact/enrich  -> pipeline_contacts.enrichment
//   - POST /v1/people/search   -> pipeline_contacts
//
// Push (M3):
//   - contact.enrich
//
// Surfe is mostly a synchronous enrich service, so there is no inbound
// webhook stream — every interaction is a pull/push pair.

const DEFAULT_HOST = "https://api.surfe.com";

const surfe = {
  key: "surfe",
  displayName: "Surfe",
  category: "Enrichment",
  provider: "Surfe",
  authType: "oauth2",
  description: "Enrich a contact from an email or LinkedIn URL — work email, mobile, job title, social profiles.",
  capabilities: ["contact.enrich", "contact.search"],
  dataBoundary:
    "A1 stores the enriched payload (with PII fields optionally redacted) and the Surfe request id. Surfe's response is never logged at the integration layer.",
  rebuildPolicy: "external-provider-boundary",
  hostAllowlist: "api.surfe.com",
  docs: ["./surfe.md"],

  pull: async function* surfePull({ since }) {
    if (typeof since === "undefined") return;
    return;
  },

  push: async function surfePush({ action }) {
    if (action !== "contact.enrich" && action !== "contact.search") {
      const err = new Error(`Surfe: unsupported action "${action}"`);
      err.statusCode = 400;
      throw err;
    }
    return { providerId: null, status: "not-implemented-yet" };
  },

  /** Surfe has no webhooks. Defensive no-op. */
  handleWebhook: async function surfeWebhook() {
    return { accepted: false, reason: "surfe-has-no-webhooks" };
  },

  /** GET /v1/me — validates the OAuth access token. */
  healthCheck: async function surfeHealth({ config, fetchImpl = globalThis.fetch }) {
    const accessToken = (config && config.accessToken) || "";
    if (!accessToken) return { ok: false, latencyMs: 0, error: "missing-credentials" };
    const start = Date.now();
    try {
      const res = await fetchImpl(`${DEFAULT_HOST}/v1/me`, {
        method: "GET",
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      const latencyMs = Date.now() - start;
      if (!res.ok) return { ok: false, latencyMs, error: `surfe-http-${res.status}` };
      return { ok: true, latencyMs, scopes: ["contact.enrich"] };
    } catch (error) {
      return { ok: false, latencyMs: Date.now() - start, error: String(error && error.message || error) };
    }
  }
};

export default surfe;
