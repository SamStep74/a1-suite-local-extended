// Pixxi — lead capture / form builder
// M1 stub.
//
// Auth:   API token (Bearer) — Pixxi also offers webhook-only mode.
// Hosts:  api.pixxi.com  ·  hooks.pixxi.com
// Docs:   https://docs.pixxi.com/
//
// Pull (M2):
//   - GET /v1/forms              -> form inventory
//   - GET /v1/submissions        -> form submissions -> pipeline_deals
//
// Push (M3):
//   - lead.status.set
//
// Webhook (M2): Pixxi posts submission events to a configured URL.

const DEFAULT_HOST = "https://api.pixxi.com/v1";

const pixxi = {
  key: "pixxi",
  displayName: "Pixxi",
  category: "Lead capture",
  provider: "Pixxi",
  authType: "api-token",
  description: "Capture form submissions (landing pages, side widgets, embedded) and route them into the Pipeline as new leads/deals.",
  capabilities: ["form.list", "submission.list", "lead.status.set"],
  dataBoundary:
    "A1 stores the form submission payload locally and the Pixxi submission id; the forms and dashboards stay on Pixxi.",
  rebuildPolicy: "external-provider-boundary",
  hostAllowlist: "api.pixxi.com",
  docs: ["./pixxi.md"],

  pull: async function* pixxiPull({ since }) {
    if (typeof since === "undefined") return;
    return;
  },

  push: async function pixxiPush({ action }) {
    if (action !== "lead.status.set") {
      const err = new Error(`Pixxi: unsupported action "${action}"`);
      err.statusCode = 400;
      throw err;
    }
    return { providerId: null, status: "not-implemented-yet" };
  },

  handleWebhook: async function pixxiWebhook({ payload }) {
    const eventType = (payload && (payload.event || payload.type)) || "submission.created";
    return { accepted: true, eventType };
  },

  /** GET /v1/forms?limit=1 — validates the API token. */
  healthCheck: async function pixxiHealth({ config, fetchImpl = globalThis.fetch }) {
    const token = (config && config.apiToken) || "";
    if (!token) return { ok: false, latencyMs: 0, error: "missing-credentials" };
    const start = Date.now();
    try {
      const res = await fetchImpl(`${DEFAULT_HOST}/forms?limit=1`, {
        method: "GET",
        headers: { Authorization: `Bearer ${token}` }
      });
      const latencyMs = Date.now() - start;
      if (!res.ok) return { ok: false, latencyMs, error: `pixxi-http-${res.status}` };
      return { ok: true, latencyMs, scopes: ["forms.read"] };
    } catch (error) {
      return { ok: false, latencyMs: Date.now() - start, error: String(error && error.message || error) };
    }
  }
};

export default pixxi;
