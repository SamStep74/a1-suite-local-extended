# Surfe integration

| | |
|---|---|
| **Tube key** | `surfe` |
| **Provider** | Surfe |
| **Category** | Enrichment |
| **Auth** | OAuth2 (Authorization Code + refresh) |
| **Hosts** | `api.surfe.com` |
| **Source** | `server/crm-tube/integrations/surfe.js` |

## Role in the Tube

Surfe is a *secondary* enricher alongside Apollo. We use Surfe specifically
for LinkedIn-first enrichment (you paste a LinkedIn URL, you get a fully
populated contact) and for filling in gaps Apollo didn't return.

## Surface mapping

| Surfe | Tube |
|---|---|
| `POST /v1/contact/enrich` (by email) | `tube_contacts.enrichment` |
| `POST /v1/contact/enrich` (by LinkedIn) | `tube_contacts` (new or merge) |
| `POST /v1/people/search` | `tube_contacts` (new) |

## Tube actions that call Surfe

- `surfe.contact.enrich` — explicit one-shot from a contact drawer

## Webhooks

Surfe has no native webhooks. Surfe is a synchronous enrich service — every
interaction is a pull/push pair.

## Sovereignty

- The enriched payload (with PII fields optionally redacted) is stored in
  `tube_contacts.enrichment`. Surfe's response body is **never** logged
  at the integration layer.
- The Surfe host must be in `ARMOSPHERA_ONE_EGRESS_ALLOWLIST`.
