// Make (formerly Integromat) — workflow automation / no-code integration
// M2: real pull. GET /scenarios (paginated) and an opt-in GET /scenarios/{id}/logs.
// M2 also implements scenario.run and hook.send as push actions.

const DEFAULT_HOST = "https://eu1.make.com/api/v2";
const HOST_BY_REGION = {
  eu1: "https://eu1.make.com/api/v2",
  us1: "https://us1.make.com/api/v2"
};

async function* makeListScenarios(apiToken, region, { cursor, limit = 100 } = {}) {
  const host = HOST_BY_REGION[region] || DEFAULT_HOST;
  const qs = new URLSearchParams();
  qs.set("limit", String(limit));
  if (cursor) qs.set("cursor", cursor);
  const res = await fetch(`${host}/scenarios?${qs.toString()}`, {
    method: "GET",
    headers: { Authorization: `Token ${apiToken}` }
  });
  if (!res.ok) {
    const err = new Error(`make-scenarios http-${res.status}`);
    err.statusCode = res.status;
    throw err;
  }
  const body = await res.json();
  const items = Array.isArray(body.scenarios) ? body.scenarios : [];
  for (const item of items) yield item;
  const next = body.cursor;
  if (next) yield* makeListScenarios(apiToken, region, { cursor: next, limit });
}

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

  pull: async function* makePull({ config }) {
    const apiToken = (config && config.apiToken) || "";
    if (!apiToken) return;
    const region = (config && config.region) || "eu1";
    for await (const scenario of makeListScenarios(apiToken, region)) {
      yield { kind: "scenario", id: scenario.id, name: scenario.name || null };
    }
  },

  push: async function makePush({ action, entity, config }) {
    const apiToken = (config && config.apiToken) || "";
    if (!apiToken) {
      const err = new Error("Make: missing API token");
      err.statusCode = 401;
      throw err;
    }
    const region = (config && config.region) || "eu1";
    const host = HOST_BY_REGION[region] || DEFAULT_HOST;
    if (action === "scenario.run") {
      const res = await fetch(`${host}/scenarios/${encodeURIComponent(entity.scenario_id)}/run`, {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Token ${apiToken}` },
        body: JSON.stringify({ data: entity.data || {} })
      });
      if (!res.ok) {
        const err = new Error(`make-run http-${res.status}`);
        err.statusCode = res.status;
        throw err;
      }
      const body = await res.json().catch(() => ({}));
      return { providerId: body.executionId || body.id || null, status: "ok" };
    }
    if (action === "hook.send") {
      const url = entity.hook_url || (config && config.defaultHookUrl);
      if (!url) {
        const err = new Error("Make: hook.send requires entity.hook_url or config.defaultHookUrl");
        err.statusCode = 400;
        throw err;
      }
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(entity.data || {})
      });
      if (!res.ok) {
        const err = new Error(`make-hook http-${res.status}`);
        err.statusCode = res.status;
        throw err;
      }
      return { providerId: null, status: "ok" };
    }
    const err = new Error(`Make: unsupported action "${action}"`);
    err.statusCode = 400;
    throw err;
  },

  handleWebhook: async function makeWebhook({ payload }) {
    const eventType = (payload && payload.event_type) || "make.custom";
    return { accepted: true, eventType };
  },

  healthCheck: async function makeHealth({ config, fetchImpl = globalThis.fetch }) {
    const apiToken = (config && config.apiToken) || "";
    if (!apiToken) return { ok: false, latencyMs: 0, error: "missing-credentials" };
    const region = (config && config.region) || "eu1";
    const host = HOST_BY_REGION[region] || DEFAULT_HOST;
    const start = Date.now();
    try {
      const res = await fetchImpl(`${host}/users/me`, {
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
