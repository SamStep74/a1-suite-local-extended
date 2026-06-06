# Pixxi integration

| | |
|---|---|
| **Pipeline key** | `pixxi` |
| **Provider** | Pixxi |
| **Category** | Lead capture |
| **Auth** | API token (Bearer) or webhook-only |
| **Hosts** | `api.pixxi.com` |
| **Source** | `server/crm-pipeline/integrations/pixxi.js` |

## Role in the Pipeline

Pixxi is the form-builder. Pipeline uses it for lightweight lead capture
(landing pages, side widgets, embedded forms). Every submission becomes
a `pipeline_deals` row (source=`pixxi`) with the form payload in
`custom_fields`.

## Surface mapping

| Pixxi | Pipeline |
|---|---|
| `GET /v1/forms` | form inventory (read-only) |
| `GET /v1/submissions` | `pipeline_deals` (source=pixxi) |
| `POST /v1/leads/{id}/status` | invoked by `pixxi.lead.status.set` |

## Pipeline actions that call Pixxi

- `pixxi.lead.status.set` — push lead status back to Pixxi when the
  Pipeline moves the deal to a new stage.

## Webhooks

Pixxi posts submission events to a configured URL. The Pipeline accepts
them on `POST /api/crm/pipeline/integrations/pixxi/webhook` and creates
a `pipeline_deals` row in the `Lead` stage of the default pipeline.

## Sovereignty

- We store the form submission payload locally and the Pixxi submission
  id; the forms and dashboards stay on Pixxi.
- The Pixxi host must be in `ARMOSPHERA_ONE_EGRESS_ALLOWLIST`.
