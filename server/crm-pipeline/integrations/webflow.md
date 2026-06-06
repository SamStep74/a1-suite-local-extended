# Webflow integration

| | |
|---|---|
| **Pipeline key** | `webflow` |
| **Provider** | Webflow |
| **Category** | Web & CMS |
| **Auth** | API token (Bearer) |
| **Hosts** | `api.webflow.com`, `webhooks.webflow.com` |
| **Source** | `server/crm-pipeline/integrations/webflow.js` |

## Role in the Pipeline

Webflow is the website + CMS. Pipeline captures every form submission from
configured Webflow sites as a new `pipeline_deals` row (source=`webflow`),
and can push field updates back into a CMS item as a deal progresses
(e.g. "case study" status synced back to the Webflow CMS).

## Surface mapping

| Webflow | Pipeline |
|---|---|
| `GET /v2/sites/{id}/form_submissions` | `pipeline_deals` (source=webflow) |
| `GET /v2/collections/{id}/items` | `pipeline_organizations` (CMS items, opt-in) |
| `PATCH /v2/collections/{id}/items/{item_id}` | invoked by `webflow.cms.update` |

## Pipeline actions that call Webflow

- `webflow.cms.update` — push a field back to a CMS item (e.g. customer
  testimonial status, renewal date).

## Webhooks

Webflow posts `form_submission` events to a configured URL. The Pipeline
verifies the `x-webflow-signature` HMAC-SHA256 header using the
per-integration shared secret before the body touches the DB.

## Sovereignty

- We store the form submission payload locally and the Webflow submission
  id; the site and CMS stay on Webflow.
- The Webflow hosts must be in `ARMOSPHERA_ONE_EGRESS_ALLOWLIST`.
