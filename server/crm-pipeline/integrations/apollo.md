# Apollo integration

| | |
|---|---|
| **Pipeline key** | `apollo` |
| **Provider** | Apollo.io |
| **Category** | Lead intelligence |
| **Auth** | API key (header `x-api-key`) |
| **Hosts** | `api.apollo.io` |
| **Source** | `server/crm-pipeline/integrations/apollo.js` |

## Role in the Pipeline

Apollo is the primary source for contact & company enrichment. The Pipeline
treats Apollo as **read-mostly** — we enrich contacts we already have and we
search Apollo for new ones, but we never push back into Apollo as a system
of record.

## Surface mapping

| Apollo | Pipeline |
|---|---|
| `POST /v1/people/match` | `pipeline_contacts.enrichment` |
| `POST /v1/people/search` | `pipeline_contacts` (new rows) |
| `POST /v1/organizations/match` | `pipeline_organizations.enrichment` |
| `POST /v1/organizations/search` | `pipeline_organizations` (new rows) |

## Field mappings (default)

- `person.first_name` → `pipeline_contacts.first_name`
- `person.last_name` → `pipeline_contacts.last_name`
- `person.email` → `pipeline_contacts.email`
- `person.title` → `pipeline_contacts.title`
- `person.linkedin_url` → `pipeline_contacts.linkedin_url`
- `person.employment_history[*].company_name` → `pipeline_organizations.name`
- `organization.domain` → `pipeline_organizations.domain`
- `organization.industry` → `pipeline_organizations.industry`
- `organization.estimated_num_employees` → `pipeline_organizations.size`

## Pipeline actions that call Apollo

- `apollo.contact.enrich` — one-shot enrich by email or LinkedIn URL
- `apollo.contact.search` — Pipeline search drawer
- `apollo.company.enrich` — company 360 drawer
- `apollo.company.search` — Pipeline company search

## Sovereignty

- PII fields are stored locally; the integration row only keeps the Apollo
  person id and a `payload_fingerprint` (sha256-prefix).
- The Apollo host must be in `ARMOSPHERA_ONE_EGRESS_ALLOWLIST` before
  `status` can move to `connected`.
- No SDK — the client is a 50-line `fetch` wrapper so the package stays
  small and auditable.

## Webhooks

Apollo does not provide webhooks natively. The sync engine pulls on a
schedule (default: hourly) and re-checks every contact that was last enriched
> 30 days ago.
