# Surfe integration

| | |
|---|---|
| **Pipeline key** | `surfe` |
| **Provider** | Surfe |
| **Category** | Enrichment |
| **Auth** | OAuth2 (Authorization Code + refresh) |
| **Hosts** | `api.surfe.com` |
| **Source** | `server/crm-pipeline/integrations/surfe.js` |

## Role in the Pipeline

Surfe is a *secondary* enricher alongside Apollo. We use Surfe specifically
for LinkedIn-first enrichment (you paste a LinkedIn URL, you get a fully
populated contact) and for filling in gaps Apollo didn't return.

## Surface mapping

| Surfe | Pipeline |
|---|---|
| `POST /v1/contact/enrich` (by email) | `pipeline_contacts.enrichment` |
| `POST /v1/contact/enrich` (by LinkedIn) | `pipeline_contacts` (new or merge) |
| `POST /v1/people/search` | `pipeline_contacts` (new) |

## Pipeline actions that call Surfe

- `surfe.contact.enrich` — explicit one-shot from a contact drawer

## Webhooks

Surfe has no native webhooks. Surfe is a synchronous enrich service — every
interaction is a pull/push pair.

## Sovereignty

- The enriched payload (with PII fields optionally redacted) is stored in
  `pipeline_contacts.enrichment`. Surfe's response body is **never** logged
  at the integration layer.
- The Surfe host must be in `ARMOSPHERA_ONE_EGRESS_ALLOWLIST`.
