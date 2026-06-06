// Surfe — contact enrichment (email/LinkedIn -> phone, title, socials)
// M2: real pull. POST /v1/contact/enrich for each contact missing enrichment
// data, upsert into pipeline_contacts.

import { upsertContact } from "../upsert.js";

const DEFAULT_HOST = "https://api.surfe.com";

function mapSurfeContact(orgId, payload, contact) {
  if (!payload) return null;
  return {
    id: contact?.id,                       // preserve the existing row id if present
    organization_id: contact?.organization_id || null,
    first_name: payload.first_name || contact?.first_name || null,
    last_name:  payload.last_name  || contact?.last_name  || null,
    full_name:  payload.full_name  || [payload.first_name, payload.last_name].filter(Boolean).join(" ") || contact?.full_name || null,
    email:      payload.email      || contact?.email || null,
    phone:      payload.phone      || payload.mobile_phone || contact?.phone || null,
    title:      payload.job_title  || payload.title || contact?.title || null,
    linkedin_url: payload.linkedin_url || contact?.linkedin_url || null,
    source: "surfe",
    source_id: payload.linkedin_url || payload.email || contact?.source_id || "",
    enrichment: { ...(contact?.enrichment || {}), surfe: payload },
    lead_score: contact?.lead_score ?? null,
    status: contact?.status || "enriched",
    custom_fields: contact?.custom_fields || null
  };
}

async function surfeEnrichContact(accessToken, input) {
  const res = await fetch(`${DEFAULT_HOST}/v1/contact/enrich`, {
    method: "POST",
    headers: { "content-type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({
      email: input.email || undefined,
      linkedin_url: input.linkedin_url || undefined
    })
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const err = new Error(`surfe-enrich http-${res.status}: ${text.slice(0, 200)}`);
    err.statusCode = res.status;
    throw err;
  }
  return res.json();
}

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

  /**
   * M2: pull walks every contact in the org that has either an email or a
   * linkedin_url but no `enrichment.surfe` yet, calls /v1/contact/enrich,
   * and upserts the merged row.
   */
  pull: async function* surfePull({ config, db, orgId }) {
    const accessToken = (config && config.accessToken) || "";
    if (!accessToken) return;
    const candidates = db.prepare(`
      SELECT id, organization_id, first_name, last_name, full_name, email,
             phone, title, linkedin_url, source, source_id, enrichment,
             lead_score, status, custom_fields
      FROM pipeline_contacts
      WHERE org_id = ?
        AND (email IS NOT NULL OR linkedin_url IS NOT NULL)
        AND (enrichment IS NULL OR json_extract(enrichment, '$.surfe') IS NULL)
      LIMIT 200
    `).all(orgId);
    for (const contact of candidates) {
      try {
        const enriched = await surfeEnrichContact(accessToken, {
          email: contact.email,
          linkedin_url: contact.linkedin_url
        });
        const row = mapSurfeContact(orgId, enriched, contact);
        if (!row) continue;
        const contactId = upsertContact(db, orgId, row);
        yield { kind: "contact", id: contactId };
      } catch (error) {
        // continue pulling the rest; record via audit
        yield { kind: "error", error: String(error && error.message || error), contactId: contact.id };
      }
    }
  },

  push: async function surfePush({ action, entity, config }) {
    const accessToken = (config && config.accessToken) || "";
    if (!accessToken) {
      const err = new Error("Surfe: missing access token");
      err.statusCode = 401;
      throw err;
    }
    if (action === "contact.enrich" || action === "contact.search") {
      const payload = await surfeEnrichContact(accessToken, {
        email: entity.email,
        linkedin_url: entity.linkedin_url
      });
      return { providerId: payload?.id || null, status: "ok", payload };
    }
    const err = new Error(`Surfe: unsupported action "${action}"`);
    err.statusCode = 400;
    throw err;
  },

  handleWebhook: async function surfeWebhook() {
    return { accepted: false, reason: "surfe-has-no-webhooks" };
  },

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
