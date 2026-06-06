// Pixxi — lead capture / form builder
// M2: real pull. GET /v1/forms, then for each form GET /v1/submissions.
// Each submission becomes a pipeline_deals row (source=pixxi) in the Lead stage.

import { upsertContact, upsertOrganization, upsertDealInDefaultPipeline } from "../upsert.js";

const DEFAULT_HOST = "https://api.pixxi.com/v1";

function pick(obj, ...keys) {
  for (const key of keys) {
    if (obj && obj[key] !== undefined && obj[key] !== null && obj[key] !== "") return obj[key];
  }
  return null;
}

async function pixxiListForms(apiToken) {
  const res = await fetch(`${DEFAULT_HOST}/forms?limit=100`, {
    method: "GET",
    headers: { Authorization: `Bearer ${apiToken}` }
  });
  if (!res.ok) {
    const err = new Error(`pixxi-forms http-${res.status}`);
    err.statusCode = res.status;
    throw err;
  }
  const body = await res.json();
  return Array.isArray(body.data) ? body.data : (Array.isArray(body.forms) ? body.forms : []);
}

async function* pixxiListSubmissions(apiToken, formId, { cursor, limit = 100 } = {}) {
  const qs = new URLSearchParams();
  qs.set("form_id", String(formId));
  qs.set("limit", String(limit));
  if (cursor) qs.set("cursor", cursor);
  const res = await fetch(`${DEFAULT_HOST}/submissions?${qs.toString()}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${apiToken}` }
  });
  if (!res.ok) {
    const err = new Error(`pixxi-submissions http-${res.status}`);
    err.statusCode = res.status;
    throw err;
  }
  const body = await res.json();
  const items = Array.isArray(body.data) ? body.data : [];
  for (const item of items) yield item;
  const next = body.next_cursor || body.cursor;
  if (next) yield* pixxiListSubmissions(apiToken, formId, { cursor: next, limit });
}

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

  pull: async function* pixxiPull({ config, db, orgId }) {
    const apiToken = (config && config.apiToken) || "";
    if (!apiToken) return;
    const ensureDefault = (orgIdArg) => {
      const row = db.prepare("SELECT id FROM pipeline_pipelines WHERE org_id = ? AND is_default = 1").get(orgIdArg);
      return row ? row.id : null;
    };
    const forms = await pixxiListForms(apiToken);
    for (const form of forms) {
      for await (const submission of pixxiListSubmissions(apiToken, form.id)) {
        const data = submission.data || submission.payload || {};
        const firstName = pick(data, "first_name", "firstName", "first-name", "name") || "";
        const lastName  = pick(data, "last_name", "lastName", "last-name", "surname") || "";
        const fullName  = pick(data, "name", "full_name", "fullName") || [firstName, lastName].filter(Boolean).join(" ");
        const email     = pick(data, "email", "emailAddress");
        const phone     = pick(data, "phone", "phoneNumber", "tel");
        const company   = pick(data, "company", "organization", "business");
        const externalId = String(submission.id || submission._id || "");
        if (!externalId) continue;
        let contactId = null;
        if (email || fullName) {
          contactId = upsertContact(db, orgId, {
            first_name: firstName || null,
            last_name:  lastName  || null,
            full_name:  fullName  || null,
            email:      email     || null,
            phone:      phone     || null,
            source: "pixxi",
            source_id: externalId,
            enrichment: { submission, data, formId: form.id },
            status: "new"
          });
        }
        let organizationId = null;
        if (company) {
          organizationId = upsertOrganization(db, orgId, {
            name: company,
            source: "pixxi",
            source_id: `${form.id}:${externalId}:${company}`
          });
        }
        const dealId = upsertDealInDefaultPipeline(db, orgId, {
          title: fullName ? `${fullName}${company ? ` — ${company}` : ""}` : (email || "Pixxi form submission"),
          value: 0,
          contact_id: contactId,
          organization_id: organizationId,
          source: "pixxi",
          source_id: externalId,
          custom_fields: { submission, formId: form.id, formName: form.name }
        }, ensureDefault);
        yield { kind: "deal", id: dealId };
      }
    }
  },

  push: async function pixxiPush({ action, entity, config }) {
    const apiToken = (config && config.apiToken) || "";
    if (!apiToken) {
      const err = new Error("Pixxi: missing API token");
      err.statusCode = 401;
      throw err;
    }
    if (action === "lead.status.set") {
      const res = await fetch(`${DEFAULT_HOST}/leads/${encodeURIComponent(entity.lead_id)}/status`, {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Bearer ${apiToken}` },
        body: JSON.stringify({ status: entity.status })
      });
      if (!res.ok) {
        const err = new Error(`pixxi-lead-status http-${res.status}`);
        err.statusCode = res.status;
        throw err;
      }
      return { providerId: entity.lead_id, status: "ok" };
    }
    const err = new Error(`Pixxi: unsupported action "${action}"`);
    err.statusCode = 400;
    throw err;
  },

  handleWebhook: async function pixxiWebhook({ payload }) {
    const eventType = (payload && (payload.event || payload.type)) || "submission.created";
    return { accepted: true, eventType };
  },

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
