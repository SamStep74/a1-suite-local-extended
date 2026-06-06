// Instantly — cold email outreach automation
// M2: real pull. GET /v1/campaigns + GET /v1/campaigns/{id}/replies.
// Campaigns become pipeline_sequences; replies become pipeline_activities.

import { upsertActivity } from "../upsert.js";

const DEFAULT_HOST = "https://api.instantly.ai";

async function* instantlyListCampaigns(apiKey, { starting_after, limit = 100 } = {}) {
  const qs = new URLSearchParams();
  qs.set("limit", String(limit));
  if (starting_after) qs.set("starting_after", starting_after);
  const res = await fetch(`${DEFAULT_HOST}/v1/campaigns?${qs.toString()}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${apiKey}` }
  });
  if (!res.ok) {
    const err = new Error(`instantly-campaigns http-${res.status}`);
    err.statusCode = res.status;
    throw err;
  }
  const body = await res.json();
  const items = Array.isArray(body.items) ? body.items : (Array.isArray(body.data) ? body.data : []);
  for (const item of items) yield item;
  const next = body.next_cursor || body.starting_after;
  if (next && items.length >= limit) yield* instantlyListCampaigns(apiKey, { starting_after: next, limit });
}

async function* instantlyListReplies(apiKey, campaignId, { limit = 100 } = {}) {
  const qs = new URLSearchParams();
  qs.set("campaign_id", String(campaignId));
  qs.set("limit", String(limit));
  const res = await fetch(`${DEFAULT_HOST}/v1/campaigns/${encodeURIComponent(campaignId)}/replies?${qs.toString()}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${apiKey}` }
  });
  if (!res.ok) {
    // 404 means the campaign has no replies endpoint — skip silently
    if (res.status === 404) return;
    const err = new Error(`instantly-replies http-${res.status}`);
    err.statusCode = res.status;
    throw err;
  }
  const body = await res.json();
  const items = Array.isArray(body.items) ? body.items : (Array.isArray(body.data) ? body.data : []);
  for (const item of items) yield item;
}

const instantly = {
  key: "instantly",
  displayName: "Instantly",
  category: "Outreach",
  provider: "Instantly.ai",
  authType: "api-key",
  description: "Cold email outreach at scale — campaigns, warmup, reply detection, and reply landing on the deal timeline.",
  capabilities: ["campaign.enroll", "lead.status.set", "campaign.list", "reply.list"],
  dataBoundary:
    "A1 stores campaign definitions, enrollment state, and reply activity references. Email bodies stay on Instantly unless the operator explicitly opts in to mirror them locally.",
  rebuildPolicy: "external-provider-boundary",
  hostAllowlist: "api.instantly.ai",
  docs: ["./instantly.md"],

  pull: async function* instantlyPull({ config, db, orgId }) {
    const apiKey = (config && config.apiKey) || "";
    if (!apiKey) return;
    for await (const campaign of instantlyListCampaigns(apiKey)) {
      // Upsert as a sequence.
      const sequenceId = upsertInstantlySequence(db, orgId, campaign);
      yield { kind: "sequence", id: sequenceId, campaignId: campaign.id };
      for await (const reply of instantlyListReplies(apiKey, campaign.id)) {
        const activity = mapInstantlyReplyToActivity(orgId, reply, campaign);
        if (!activity) continue;
        const activityId = upsertActivity(db, orgId, activity);
        yield { kind: "activity", id: activityId, sequenceId };
      }
    }
  },

  push: async function instantlyPush({ action, entity, config }) {
    const apiKey = (config && config.apiKey) || "";
    if (!apiKey) {
      const err = new Error("Instantly: missing API key");
      err.statusCode = 401;
      throw err;
    }
    if (action === "campaign.enroll") {
      const res = await fetch(`${DEFAULT_HOST}/v1/campaigns/${encodeURIComponent(entity.campaign_id)}/leads`, {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ email: entity.email, first_name: entity.first_name, last_name: entity.last_name })
      });
      if (!res.ok) {
        const err = new Error(`instantly-enroll http-${res.status}`);
        err.statusCode = res.status;
        throw err;
      }
      const body = await res.json();
      return { providerId: body.id || null, status: "ok" };
    }
    if (action === "lead.status.set") {
      const res = await fetch(`${DEFAULT_HOST}/v1/leads/${encodeURIComponent(entity.lead_id)}/status`, {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ status: entity.status })
      });
      if (!res.ok) {
        const err = new Error(`instantly-lead-status http-${res.status}`);
        err.statusCode = res.status;
        throw err;
      }
      return { providerId: entity.lead_id, status: "ok" };
    }
    const err = new Error(`Instantly: unsupported action "${action}"`);
    err.statusCode = 400;
    throw err;
  },

  handleWebhook: async function instantlyWebhook({ payload }) {
    const eventType = (payload && (payload.event_type || payload.event)) || "unknown";
    return { accepted: true, eventType };
  },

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

function mapInstantlyReplyToActivity(orgId, reply, campaign) {
  const externalId = String(reply.id || reply.event_id || "");
  if (!externalId) return null;
  return {
    kind: "email",
    direction: "inbound",
    subject: reply.subject || `Reply: ${campaign.name || ""}`,
    body: null,                          // operator opt-in only
    status: "completed",
    integration_key: "instantly",
    external_id: externalId,
    occurred_at: reply.timestamp || reply.received_at || new Date().toISOString()
  };
}

function upsertInstantlySequence(db, orgId, campaign) {
  const id = `pipeline-seq-instantly-${campaign.id}`;
  const now = new Date().toISOString();
  const existing = db.prepare(`
    SELECT id FROM pipeline_sequences WHERE org_id = ? AND integration_key = 'instantly' AND external_id = ?
  `).get(orgId, String(campaign.id));
  const sequenceId = existing ? existing.id : id;
  db.prepare(`
    INSERT INTO pipeline_sequences (
      id, org_id, name, description, steps, is_active, integration_key, external_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      description = excluded.description,
      steps = excluded.steps,
      is_active = excluded.is_active,
      updated_at = excluded.updated_at
  `).run(
    sequenceId,
    orgId,
    campaign.name || `Instantly campaign ${campaign.id}`,
    campaign.status ? `Status: ${campaign.status}` : null,
    JSON.stringify(campaign.steps || []),
    campaign.status === "active" ? 1 : 0,
    "instantly",
    String(campaign.id),
    now,
    now
  );
  return sequenceId;
}

export default instantly;
