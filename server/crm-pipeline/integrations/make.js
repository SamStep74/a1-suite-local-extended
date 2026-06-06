// Make (formerly Integromat) — workflow automation / no-code integration
// M1 stub.
//
// Auth:   API token (x-imt-make-app-key or Authorization Bearer) or OAuth2.
// Hosts:  eu1.make.com  ·  us1.make.com  ·  hooks.zapier.com  (Make webhooks)
// Docs:   https://developers.make.com/
//
// Pull (M2):
//   - GET /scenarios           -> workflow inventory
//   - GET /scenarios/{id}/logs -> recent runs
//
// Push (M3):
//   - scenario.run (start a Make scenario by id, with a JSON payload)
//   - hook.send  (POST to a Make Hook URL we stored on the integration row)
//
// Webhook (M2): the shared `POST /api/crm/pipeline/events` envelope, not
// the per-tool URL — Make custom webhooks are pre-normalized.

const DEFAULT_HOST = "https://eu1.make.com/api/v2";

const makeIntegration = {
  key: "make",
  displayName: "Make",
  category: "Automation",
  provider: "Make (Celonis)",
  authType: "api-key",
  description: "Orchestrate Make scenarios from Pipeline workflows; receive Make custom-webhook events as Pipeline triggers.",
  capabilities: ["scenario.run", "hook.send", "scenario.list"],
  dataBoundary:
    "A1 stores scenario ids, hook URLs, and the SHA-256 fingerprint of the latest payload. We never store scenario blue-prints or Make account credentials in plaintext.",
  rebuildPolicy: "external-provider-boundary",
  hostAllowlist: "eu1.make.com,us1.make.com,hooks.zapier.com",
  docs: ["./make.md"],

  pull: async function* makePull({ since }) {
    if (typeof since === "undefined") return;
    return;
  },

  push: async function makePush({ action, entity }) {
    if (action !== "scenario.run" && action !== "hook.send") {
      const err = new Error(`Make: unsupported action "${action}"`);
      err.statusCode = 400;
      throw err;
    }
    return { providerId: null, status: "not-implemented-yet" };
  },

  handleWebhook: async function makeWebhook({ payload }) {
    const eventType = (payload && payload.event_type) || "make.custom";
    return { accepted: true, eventType };
  },

  /** GET /users/me — validates the API token. */
  healthCheck: async function makeHealth({ config, fetchImpl = globalThis.fetch }) {
    const apiToken = (config && config.apiToken) || "";
    if (!apiToken) return { ok: false, latencyMs: 0, error: "missing-credentials" };
    const start = Date.now();
    try {
      const res = await fetchImpl(`${DEFAULT_HOST}/users/me`, {
        method: "GET",
        headers: { Authorization: `Token ${apiToken}` }
      });
      const latencyMs = Date.now() - start;
      if (!res.ok) return { ok: false, latencyMs, error: `make-http-${res.status}` };
      return { ok: true, latencyMs, scopes: ["scenarios.read", "scenarios.run"] };
    } catch (error) {
      return { ok: false, latencyMs: Date.now() - start, error: String(error && error.message || error) };
    }
  }
};

export default makeIntegration;
