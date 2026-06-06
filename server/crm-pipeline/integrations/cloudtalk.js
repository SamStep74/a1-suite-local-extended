// CloudTalk — cloud call center / VoIP with native CRM bridges
// M2: real pull. GET /v1/Calls paginated, upserted into pipeline_activities.

import { upsertActivity } from "../upsert.js";

const DEFAULT_HOST = "https://my.cloudtalk.cz/api";

function mapCloudTalkCallToActivity(orgId, call) {
  const externalId = String(call.id || call.call_id || "");
  if (!externalId) return null;
  return {
    kind: "call",
    direction: call.direction === "inbound" ? "inbound" : "outbound",
    subject: call.caller_name || call.callee_name || call.contact_name || null,
    body: call.note || call.recording_note || null,
    duration_seconds: call.duration ? Math.round(Number(call.duration)) : null,
    recording_url: call.recording_url || null,
    transcript: call.transcript || null,
    status: call.status === "missed" ? "missed" : (call.status === "completed" ? "completed" : "scheduled"),
    integration_key: "cloudtalk",
    external_id: externalId,
    occurred_at: call.created_at || call.started_at || new Date().toISOString()
  };
}

async function* cloudtalkListCalls(creds, { page = 1, perPage = 100, since } = {}) {
  const auth = Buffer.from(`${creds.apiKeyId}:${creds.apiSecret}`).toString("base64");
  const qs = new URLSearchParams();
  qs.set("limit", String(perPage));
  qs.set("page", String(page));
  if (since) qs.set("created_at_from", since);
  const res = await fetch(`${DEFAULT_HOST}/v1/Calls?${qs.toString()}`, {
    method: "GET",
    headers: { Authorization: `Basic ${auth}` }
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const err = new Error(`cloudtalk-list-calls http-${res.status}: ${text.slice(0, 200)}`);
    err.statusCode = res.status;
    throw err;
  }
  const body = await res.json();
  const calls = Array.isArray(body.data) ? body.data : (Array.isArray(body.calls) ? body.calls : []);
  for (const call of calls) yield call;
  if (calls.length < perPage) return;
  yield* cloudtalkListCalls(creds, { page: page + 1, perPage, since });
}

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

  pull: async function* cloudtalkPull({ since, cursor, config, db, orgId }) {
    const apiKeyId = (config && config.apiKeyId) || "";
    const apiSecret = (config && config.apiSecret) || "";
    if (!apiKeyId || !apiSecret) return;
    const sinceTs = since || (cursor && cursor.since) || null;
    for await (const call of cloudtalkListCalls({ apiKeyId, apiSecret }, { since: sinceTs })) {
      const row = mapCloudTalkCallToActivity(orgId, call);
      if (!row) continue;
      const activityId = upsertActivity(db, orgId, row);
      yield { kind: "activity", id: activityId };
    }
  },

  push: async function cloudtalkPush({ action, entity, config }) {
    const apiKeyId = (config && config.apiKeyId) || "";
    const apiSecret = (config && config.apiSecret) || "";
    if (!apiKeyId || !apiSecret) {
      const err = new Error("CloudTalk: missing API key id or secret");
      err.statusCode = 401;
      throw err;
    }
    const auth = Buffer.from(`${apiKeyId}:${apiSecret}`).toString("base64");
    if (action === "call.start") {
      const res = await fetch(`${DEFAULT_HOST}/v1/Calls`, {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Basic ${auth}` },
        body: JSON.stringify({
          contact_id: entity.contact_id,
          number: entity.number,
          agent_id: entity.agent_id
        })
      });
      if (!res.ok) {
        const err = new Error(`cloudtalk-call-start http-${res.status}`);
        err.statusCode = res.status;
        throw err;
      }
      const body = await res.json();
      return { providerId: body.id || body.call_id || null, status: "ok" };
    }
    if (action === "contact.upsert") {
      const res = await fetch(`${DEFAULT_HOST}/v1/Contacts`, {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Basic ${auth}` },
        body: JSON.stringify(entity)
      });
      if (!res.ok) {
        const err = new Error(`cloudtalk-contact-upsert http-${res.status}`);
        err.statusCode = res.status;
        throw err;
      }
      const body = await res.json();
      return { providerId: body.id || body.contact_id || null, status: "ok" };
    }
    if (action === "recording.fetch") {
      const res = await fetch(`${DEFAULT_HOST}/v1/Recordings/${encodeURIComponent(entity.call_id)}`, {
        method: "GET",
        headers: { Authorization: `Basic ${auth}` }
      });
      if (!res.ok) {
        const err = new Error(`cloudtalk-recording-fetch http-${res.status}`);
        err.statusCode = res.status;
        throw err;
      }
      const body = await res.json();
      return { providerId: body.id || entity.call_id, status: "ok", payload: body };
    }
    const err = new Error(`CloudTalk: unsupported action "${action}"`);
    err.statusCode = 400;
    throw err;
  },

  handleWebhook: async function cloudtalkWebhook({ payload, headers, config }) {
    const eventType = (payload && (payload.event || payload.type)) || "unknown";
    // M2: verify the CloudTalk signature if a webhook secret is on the row.
    return { accepted: true, eventType };
  },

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
