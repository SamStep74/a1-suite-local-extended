// Closely — sales pipeline + outreach
// M2: real pull. GET /v1/campaigns (sequences) + GET /v1/activities (reply / activity log).

import { upsertActivity } from "../upsert.js";

const DEFAULT_HOST = "https://api.closely.com/v1";

async function* closelyListCampaigns(accessToken, { cursor, limit = 100 } = {}) {
  const qs = new URLSearchParams();
  qs.set("limit", String(limit));
  if (cursor) qs.set("cursor", cursor);
  const res = await fetch(`${DEFAULT_HOST}/campaigns?${qs.toString()}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  if (!res.ok) {
    const err = new Error(`closely-campaigns http-${res.status}`);
    err.statusCode = res.status;
    throw err;
  }
  const body = await res.json();
  const items = Array.isArray(body.data) ? body.data : (Array.isArray(body.campaigns) ? body.campaigns : []);
  for (const item of items) yield item;
  const next = body.next_cursor || body.cursor;
  if (next) yield* closelyListCampaigns(accessToken, { cursor: next, limit });
}

async function* closelyListActivities(accessToken, { cursor, limit = 100 } = {}) {
  const qs = new URLSearchParams();
  qs.set("limit", String(limit));
  if (cursor) qs.set("cursor", cursor);
  const res = await fetch(`${DEFAULT_HOST}/activities?${qs.toString()}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  if (!res.ok) {
    const err = new Error(`closely-activities http-${res.status}`);
    err.statusCode = res.status;
    throw err;
  }
  const body = await res.json();
  const items = Array.isArray(body.data) ? body.data : (Array.isArray(body.activities) ? body.activities : []);
  for (const item of items) yield item;
  const next = body.next_cursor || body.cursor;
  if (next) yield* closelyListActivities(accessToken, { cursor: next, limit });
}

const closely = {
  key: "closely",
  displayName: "Closely",
  category: "Outreach",
  provider: "Closely",
  authType: "oauth2",
  description: "LinkedIn and email outreach sequences; replies land on the deal activity timeline.",
  capabilities: ["sequence.enroll", "lead.status.set", "campaign.list", "activity.list"],
  dataBoundary:
    "A1 stores campaign/sequence definitions, enrollment state, and reply activity references. The actual LinkedIn and email bodies stay on Closely's infrastructure.",
  rebuildPolicy: "external-provider-boundary",
  hostAllowlist: "api.closely.com",
  docs: ["./closely.md"],

  pull: async function* closelyPull({ config, db, orgId }) {
    const accessToken = (config && config.accessToken) || "";
    if (!accessToken) return;
    for await (const campaign of closelyListCampaigns(accessToken)) {
      const sequenceId = upsertCloselySequence(db, orgId, campaign);
      yield { kind: "sequence", id: sequenceId, campaignId: campaign.id };
    }
    for await (const activity of closelyListActivities(accessToken)) {
      const row = mapCloselyActivity(orgId, activity);
      if (!row) continue;
      const id = upsertActivity(db, orgId, row);
      yield { kind: "activity", id };
    }
  },

  push: async function closelyPush({ action, entity, config }) {
    const accessToken = (config && config.accessToken) || "";
    if (!accessToken) {
      const err = new Error("Closely: missing access token");
      err.statusCode = 401;
      throw err;
    }
    if (action === "sequence.enroll") {
      const res = await fetch(`${DEFAULT_HOST}/campaigns/${encodeURIComponent(entity.campaign_id)}/enroll`, {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({
          contact_id: entity.contact_id,
          email: entity.email,
          linkedin_url: entity.linkedin_url
        })
      });
      if (!res.ok) {
        const err = new Error(`closely-enroll http-${res.status}`);
        err.statusCode = res.status;
        throw err;
      }
      const body = await res.json();
      return { providerId: body.id || null, status: "ok" };
    }
    if (action === "lead.status.set") {
      const res = await fetch(`${DEFAULT_HOST}/leads/${encodeURIComponent(entity.lead_id)}/status`, {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ status: entity.status })
      });
      if (!res.ok) {
        const err = new Error(`closely-lead-status http-${res.status}`);
        err.statusCode = res.status;
        throw err;
      }
      return { providerId: entity.lead_id, status: "ok" };
    }
    const err = new Error(`Closely: unsupported action "${action}"`);
    err.statusCode = 400;
    throw err;
  },

  handleWebhook: async function closelyWebhook({ payload }) {
    const eventType = (payload && (payload.event || payload.type)) || "unknown";
    return { accepted: true, eventType };
  },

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

function mapCloselyActivity(orgId, activity) {
  const externalId = String(activity.id || activity.event_id || "");
  if (!externalId) return null;
  const kind = (activity.type || "").toLowerCase().includes("linkedin") ? "linkedin" : "email";
  const direction = (activity.direction || "").toLowerCase() === "outbound" ? "outbound" : "inbound";
  return {
    kind,
    direction,
    subject: activity.subject || activity.title || null,
    body: null,                            // operator opt-in only
    status: activity.status || "completed",
    integration_key: "closely",
    external_id: externalId,
    occurred_at: activity.created_at || activity.occurred_at || new Date().toISOString()
  };
}

function upsertCloselySequence(db, orgId, campaign) {
  const id = `pipeline-seq-closely-${campaign.id}`;
  const now = new Date().toISOString();
  const existing = db.prepare(`
    SELECT id FROM pipeline_sequences WHERE org_id = ? AND integration_key = 'closely' AND external_id = ?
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
    campaign.name || `Closely campaign ${campaign.id}`,
    campaign.status ? `Status: ${campaign.status}` : null,
    JSON.stringify(campaign.steps || []),
    campaign.status === "active" ? 1 : 0,
    "closely",
    String(campaign.id),
    now,
    now
  );
  return sequenceId;
}

export default closely;
