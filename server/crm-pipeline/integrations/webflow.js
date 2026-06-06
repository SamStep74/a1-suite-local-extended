// Webflow — visual web builder + CMS + form submissions
// M2: real pull. GET /v2/sites, then for each site GET /v2/sites/{id}/form_submissions.
// Each submission becomes a pipeline_deals row (source=webflow) in the Lead stage.

import { upsertContact, upsertOrganization, upsertDealInDefaultPipeline } from "../upsert.js";

const DEFAULT_HOST = "https://api.webflow.com";

function pick(obj, ...keys) {
  for (const key of keys) {
    if (obj && obj[key] !== undefined && obj[key] !== null && obj[key] !== "") return obj[key];
  }
  return null;
}

async function* webflowListSites(apiToken) {
  const res = await fetch(`${DEFAULT_HOST}/v2/sites`, {
    method: "GET",
    headers: { Authorization: `Bearer ${apiToken}` }
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const err = new Error(`webflow-sites http-${res.status}: ${text.slice(0, 200)}`);
    err.statusCode = res.status;
    throw err;
  }
  const body = await res.json();
  for (const site of (body.sites || [])) yield site;
}

async function* webflowListFormSubmissions(apiToken, siteId, { offset = 0, limit = 100 } = {}) {
  const qs = new URLSearchParams();
  qs.set("offset", String(offset));
  qs.set("limit", String(limit));
  const res = await fetch(`${DEFAULT_HOST}/v2/sites/${encodeURIComponent(siteId)}/form_submissions?${qs.toString()}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${apiToken}` }
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const err = new Error(`webflow-form-submissions http-${res.status}: ${text.slice(0, 200)}`);
    err.statusCode = res.status;
    throw err;
  }
  const body = await res.json();
  const items = Array.isArray(body.formSubmissions) ? body.formSubmissions : [];
  for (const item of items) yield item;
  if (items.length < limit) return;
  yield* webflowListFormSubmissions(apiToken, siteId, { offset: offset + limit, limit });
}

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

  pull: async function* webflowPull({ config, db, orgId }) {
    const apiToken = (config && config.apiToken) || "";
    if (!apiToken) return;
    const ensureDefault = (orgIdArg) => {
      const row = db.prepare("SELECT id FROM pipeline_pipelines WHERE org_id = ? AND is_default = 1").get(orgIdArg);
      return row ? row.id : null;
    };
    for await (const site of webflowListSites(apiToken)) {
      for await (const submission of webflowListFormSubmissions(apiToken, site.id)) {
        const data = submission.data || submission.formData || {};
        const firstName = pick(data, "first-name", "firstName", "first_name", "name") || "";
        const lastName  = pick(data, "last-name",  "lastName",  "last_name", "surname") || "";
        const fullName  = pick(data, "name", "full-name", "fullName") || [firstName, lastName].filter(Boolean).join(" ");
        const email     = pick(data, "email", "emailAddress");
        const phone     = pick(data, "phone", "phoneNumber", "tel");
        const company   = pick(data, "company", "organization", "business");
        const externalId = String(submission.id || submission._id || "");
        if (!externalId) continue;
        // Upsert a contact first so the deal can be linked.
        let contactId = null;
        if (email || fullName) {
          contactId = upsertContact(db, orgId, {
            first_name: firstName || null,
            last_name:  lastName  || null,
            full_name:  fullName  || null,
            email:      email     || null,
            phone:      phone     || null,
            source: "webflow",
            source_id: externalId,
            enrichment: { submission, data, siteId: site.id },
            status: "new"
          });
        }
        let organizationId = null;
        if (company) {
          organizationId = upsertOrganization(db, orgId, {
            name: company,
            source: "webflow",
            source_id: `${site.id}:${externalId}:${company}`
          });
        }
        const dealId = upsertDealInDefaultPipeline(db, orgId, {
          title: fullName ? `${fullName}${company ? ` — ${company}` : ""}` : (email || "Webflow form submission"),
          value: 0,
          contact_id: contactId,
          organization_id: organizationId,
          source: "webflow",
          source_id: externalId,
          custom_fields: { submission, formId: submission.formId, siteId: site.id }
        }, ensureDefault);
        yield { kind: "deal", id: dealId };
      }
    }
  },

  push: async function webflowPush({ action, entity, config }) {
    const apiToken = (config && config.apiToken) || "";
    if (!apiToken) {
      const err = new Error("Webflow: missing API token");
      err.statusCode = 401;
      throw err;
    }
    if (action === "cms.update") {
      const res = await fetch(`${DEFAULT_HOST}/v2/collections/${encodeURIComponent(entity.collection_id)}/items/${encodeURIComponent(entity.item_id)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json", Authorization: `Bearer ${apiToken}` },
        body: JSON.stringify({ fields: entity.fields || {} })
      });
      if (!res.ok) {
        const err = new Error(`webflow-cms-update http-${res.status}`);
        err.statusCode = res.status;
        throw err;
      }
      const body = await res.json();
      return { providerId: body.id || entity.item_id, status: "ok" };
    }
    const err = new Error(`Webflow: unsupported action "${action}"`);
    err.statusCode = 400;
    throw err;
  },

  /**
   * M2: verify the x-webflow-signature header (HMAC-SHA256 over the raw body)
   * using the per-integration shared secret. The secret is the same string
   * the operator pastes into the Webflow webhook UI.
   */
  handleWebhook: async function webflowWebhook({ payload, headers, config }) {
    const eventType = (payload && (payload.event || payload._type)) || "form_submission";
    const sig = (headers && (headers["x-webflow-signature"] || headers["X-Webflow-Signature"])) || "";
    const secret = (config && config.webhookSecret) || (config && config.apiToken) || "";
    let signatureVerified = false;
    if (sig && secret) {
      const crypto = require("node:crypto");
      const expected = crypto.createHmac("sha256", secret).update(JSON.stringify(payload || {})).digest("hex");
      signatureVerified = expected === sig;
    }
    return { accepted: true, eventType, signatureVerified };
  },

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
