// Apollo — sales intelligence & lead enrichment
// M2: real pull. POST /v1/people/search and /v1/organizations/search,
// paginated, upserted into pipeline_contacts and pipeline_organizations.

import { upsertOrganization, upsertContact } from "../upsert.js";

const DEFAULT_HOST = "https://api.apollo.io";

/** Map one Apollo "person" record to a Pipeline contact upsert row. */
function mapApolloPersonToContact(orgId, person, organizationId) {
  const sourceId = String(person.id || person.apollo_id || person.email || "");
  if (!sourceId) return null;
  return {
    first_name: person.first_name || null,
    last_name:  person.last_name  || null,
    full_name:  [person.first_name, person.last_name].filter(Boolean).join(" ") || person.name || null,
    email:      person.email || null,
    phone:      person.phone_number || person.sanitized_phone || null,
    title:      person.title || person.headline || null,
    linkedin_url: person.linkedin_url || null,
    organization_id: organizationId || null,
    source: "apollo",
    source_id: sourceId,
    enrichment: person,
    status: "enriched"
  };
}

function mapApolloOrgToOrganization(orgId, org) {
  const sourceId = String(org.id || org.apollo_id || org.domain || "");
  if (!sourceId) return null;
  return {
    name:     org.name || org.domain || "Unnamed",
    domain:   org.domain || null,
    industry: org.industry || null,
    size:     org.estimated_num_employees ? String(org.estimated_num_employees) : null,
    country:  org.country || null,
    phone:    org.phone || null,
    website:  org.website_url || (org.domain ? `https://${org.domain}` : null),
    source:   "apollo",
    source_id: sourceId,
    enrichment: org
  };
}

async function* apolloSearchPeople(apiKey, { page = 1, perPage = 100, query } = {}) {
  const res = await fetch(`${DEFAULT_HOST}/v1/mixed_people/search`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": apiKey },
    body: JSON.stringify({
      page,
      per_page: perPage,
      q_organization_domains: query?.domains || undefined,
      person_titles: query?.titles || undefined,
      person_locations: query?.locations || undefined,
      q_keywords: query?.keywords || undefined
    })
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const err = new Error(`apollo-people-search http-${res.status}: ${text.slice(0, 200)}`);
    err.statusCode = res.status;
    throw err;
  }
  const body = await res.json();
  const people = Array.isArray(body.people) ? body.people : [];
  for (const person of people) yield person;
  if (people.length < perPage) return;
  yield* apolloSearchPeople(apiKey, { page: page + 1, perPage, query });
}

async function* apolloSearchOrgs(apiKey, { page = 1, perPage = 100, query } = {}) {
  const res = await fetch(`${DEFAULT_HOST}/v1/organizations/search`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": apiKey },
    body: JSON.stringify({
      page,
      per_page: perPage,
      q_organization_domains: query?.domains || undefined,
      organization_locations: query?.locations || undefined,
      q_keywords: query?.keywords || undefined
    })
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const err = new Error(`apollo-orgs-search http-${res.status}: ${text.slice(0, 200)}`);
    err.statusCode = res.status;
    throw err;
  }
  const body = await res.json();
  const orgs = Array.isArray(body.organizations) ? body.organizations : [];
  for (const org of orgs) yield org;
  if (orgs.length < perPage) return;
  yield* apolloSearchOrgs(apiKey, { page: page + 1, perPage, query });
}

const apollo = {
  key: "apollo",
  displayName: "Apollo",
  category: "Lead intelligence",
  provider: "Apollo.io",
  authType: "api-key",
  description: "Enrich contacts and companies with emails, phones, job titles, and seniority.",
  capabilities: [
    "contact.enrich",
    "contact.search",
    "company.enrich",
    "company.search"
  ],
  dataBoundary:
    "A1 stores contact / company rows locally; Apollo remains the source for enrichment data. Only external ids and a payload fingerprint are kept on the integration row.",
  rebuildPolicy: "external-provider-boundary",
  hostAllowlist: "api.apollo.io",
  docs: ["./apollo.md"],

  /** M2: real paginated search. */
  pull: async function* apolloPull({ since, cursor, config, db, orgId }) {
    const apiKey = (config && config.apiKey) || "";
    if (!apiKey) return;
    const query = (cursor && cursor.query) || config?.defaultQuery || {};
    // Organizations first so we can link contacts to them.
    for await (const org of apolloSearchOrgs(apiKey, { query })) {
      const row = mapApolloOrgToOrganization(orgId, org);
      if (!row) continue;
      const orgRowId = upsertOrganization(db, orgId, row);
      yield { kind: "organization", id: orgRowId };
    }
    for await (const person of apolloSearchPeople(apiKey, { query })) {
      // Try to link the contact to an organization by domain
      const domain = person.organization?.domain || person.organization_domain || null;
      let organizationId = null;
      if (domain) {
        const existing = db.prepare(
          "SELECT id FROM pipeline_organizations WHERE org_id = ? AND source = 'apollo' AND domain = ? LIMIT 1"
        ).get(orgId, domain);
        if (existing) organizationId = existing.id;
      }
      const row = mapApolloPersonToContact(orgId, person, organizationId);
      if (!row) continue;
      const contactId = upsertContact(db, orgId, row);
      yield { kind: "contact", id: contactId };
    }
  },

  push: async function apolloPush({ action, entity, config }) {
    const apiKey = (config && config.apiKey) || "";
    if (!apiKey) {
      const err = new Error("Apollo: missing API key");
      err.statusCode = 401;
      throw err;
    }
    if (action === "contact.enrich" || action === "contact.search") {
      const res = await fetch(`${DEFAULT_HOST}/v1/people/match`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": apiKey },
        body: JSON.stringify({
          email: entity.email,
          linkedin_url: entity.linkedin_url,
          first_name: entity.first_name,
          last_name: entity.last_name,
          name: entity.full_name,
          domain: entity.domain
        })
      });
      if (!res.ok) {
        const err = new Error(`apollo-contact-enrich http-${res.status}`);
        err.statusCode = res.status;
        throw err;
      }
      const body = await res.json();
      return { providerId: body.person?.id || null, status: "ok", payload: body.person || null };
    }
    if (action === "company.enrich" || action === "company.search") {
      const res = await fetch(`${DEFAULT_HOST}/v1/organizations/match`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": apiKey },
        body: JSON.stringify({ domain: entity.domain })
      });
      if (!res.ok) {
        const err = new Error(`apollo-company-enrich http-${res.status}`);
        err.statusCode = res.status;
        throw err;
      }
      const body = await res.json();
      return { providerId: body.organization?.id || null, status: "ok", payload: body.organization || null };
    }
    const err = new Error(`Apollo: unsupported action "${action}"`);
    err.statusCode = 400;
    throw err;
  },

  handleWebhook: async function apolloWebhook() {
    return { accepted: false, reason: "apollo-has-no-webhooks" };
  },

  healthCheck: async function apolloHealth({ config, fetchImpl = globalThis.fetch }) {
    const apiKey = (config && config.apiKey) || "";
    if (!apiKey) return { ok: false, latencyMs: 0, error: "missing-credentials" };
    const start = Date.now();
    try {
      const res = await fetchImpl(`${DEFAULT_HOST}/v1/auth/health`, {
        method: "GET",
        headers: { "x-api-key": apiKey }
      });
      const latencyMs = Date.now() - start;
      if (!res.ok) return { ok: false, latencyMs, error: `apollo-http-${res.status}` };
      const body = await res.json().catch(() => ({}));
      return { ok: !!body.healthy, latencyMs, scopes: ["people.read", "organizations.read"], plan: body.plan || null };
    } catch (error) {
      return { ok: false, latencyMs: Date.now() - start, error: String(error && error.message || error) };
    }
  }
};

export default apollo;
