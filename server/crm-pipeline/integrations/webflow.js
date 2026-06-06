// Webflow — visual web builder + CMS + form submissions
// M1 stub.
//
// Auth:   API token (Bearer).
// Hosts:  api.webflow.com  ·  webhooks.webflow.com
// Docs:   https://developers.webflow.com/
//
// Pull (M2):
//   - GET /v2/collections/{id}/items          -> CMS items (optional, opt-in per workspace)
//   - GET /v2/sites/{id}/form_submissions     -> form submissions -> pipeline_deals
//
// Push (M3):
//   - cms.update (push a field back to a CMS item)
//
// Webhook (M2): Webflow posts form_submission events to a configured URL.
// Signature header: `x-webflow-signature` (HMAC-SHA256 over the body).

const DEFAULT_HOST = "https://api.webflow.com";

const webflow = {
  key: "webflow",
  displayName: "Webflow",
  category: "Web & CMS",
  provider: "Webflow",
  authType: "api-token",
  description: "Capture leads from Webflow site form submissions; push back into CMS items as deals progress.",
  capabilities: ["form.list", "cms.list", "cms.update"],
  dataBoundary:
    "A1 stores the form submission payload locally and the Webflow submission id; the site and CMS stay on Webflow.",
  rebuildPolicy: "external-provider-boundary",
  hostAllowlist: "api.webflow.com,webhooks.webflow.com",
  docs: ["./webflow.md"],

  pull: async function* webflowPull({ since }) {
    if (typeof since === "undefined") return;
    return;
  },

  push: async function webflowPush({ action }) {
    if (action !== "cms.update") {
      const err = new Error(`Webflow: unsupported action "${action}"`);
      err.statusCode = 400;
      throw err;
    }
    return { providerId: null, status: "not-implemented-yet" };
  },

  /** Verify x-webflow-signature (HMAC-SHA256) using the per-integration secret. */
  handleWebhook: async function webflowWebhook({ payload, headers }) {
    const eventType = (payload && (payload.event || payload._type)) || "form_submission";
    return { accepted: true, eventType, signatureVerified: false };
  },

  /** GET /v2/sites — confirms the token and lists sites. */
  healthCheck: async function webflowHealth({ config, fetchImpl = globalThis.fetch }) {
    const token = (config && config.apiToken) || "";
    if (!token) return { ok: false, latencyMs: 0, error: "missing-credentials" };
    const start = Date.now();
    try {
      const res = await fetchImpl(`${DEFAULT_HOST}/v2/sites`, {
        method: "GET",
        headers: { Authorization: `Bearer ${token}` }
      });
      const latencyMs = Date.now() - start;
      if (!res.ok) return { ok: false, latencyMs, error: `webflow-http-${res.status}` };
      const body = await res.json().catch(() => ({}));
      return { ok: true, latencyMs, scopes: ["sites.read"], plan: body.sites?.length || 0 };
    } catch (error) {
      return { ok: false, latencyMs: Date.now() - start, error: String(error && error.message || error) };
    }
  }
};

export default webflow;
