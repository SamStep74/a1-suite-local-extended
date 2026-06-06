# Apollo integration

| | |
|---|---|
| **Tube key** | `apollo` |
| **Provider** | Apollo.io |
| **Category** | Lead intelligence |
| **Auth** | API key (header `x-api-key`) |
| **Hosts** | `api.apollo.io` |
| **Source** | `server/crm-tube/integrations/apollo.js` |

## Role in the Tube

Apollo is the primary source for contact & company enrichment. The Tube
treats Apollo as **read-mostly** — we enrich contacts we already have and we
search Apollo for new ones, but we never push back into Apollo as a system
of record.

## Surface mapping

| Apollo | Tube |
|---|---|
| `POST /v1/people/match` | `tube_contacts.enrichment` |
| `POST /v1/people/search` | `tube_contacts` (new rows) |
| `POST /v1/organizations/match` | `tube_organizations.enrichment` |
| `POST /v1/organizations/search` | `tube_organizations` (new rows) |

## Field mappings (default)

- `person.first_name` → `tube_contacts.first_name`
- `person.last_name` → `tube_contacts.last_name`
- `person.email` → `tube_contacts.email`
- `person.title` → `tube_contacts.title`
- `person.linkedin_url` → `tube_contacts.linkedin_url`
- `person.employment_history[*].company_name` → `tube_organizations.name`
- `organization.domain` → `tube_organizations.domain`
- `organization.industry` → `tube_organizations.industry`
- `organization.estimated_num_employees` → `tube_organizations.size`

## Tube actions that call Apollo

- `apollo.contact.enrich` — one-shot enrich by email or LinkedIn URL
- `apollo.contact.search` — Tube search drawer
- `apollo.company.enrich` — company 360 drawer
- `apollo.company.search` — Tube company search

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
