# Pixxi integration

| | |
|---|---|
| **Tube key** | `pixxi` |
| **Provider** | Pixxi |
| **Category** | Lead capture |
| **Auth** | API token (Bearer) or webhook-only |
| **Hosts** | `api.pixxi.com` |
| **Source** | `server/crm-tube/integrations/pixxi.js` |

## Role in the Tube

Pixxi is the form-builder. Tube uses it for lightweight lead capture
(landing pages, side widgets, embedded forms). Every submission becomes
a `tube_deals` row (source=`pixxi`) with the form payload in
`custom_fields`.

## Surface mapping

| Pixxi | Tube |
|---|---|
| `GET /v1/forms` | form inventory (read-only) |
| `GET /v1/submissions` | `tube_deals` (source=pixxi) |
| `POST /v1/leads/{id}/status` | invoked by `pixxi.lead.status.set` |

## Tube actions that call Pixxi

- `pixxi.lead.status.set` — push lead status back to Pixxi when the
  Tube moves the deal to a new stage.

## Webhooks

Pixxi posts submission events to a configured URL. The Tube accepts
them on `POST /api/crm/tube/integrations/pixxi/webhook` and creates
a `tube_deals` row in the `Lead` stage of the default tube.

## Sovereignty

- We store the form submission payload locally and the Pixxi submission
  id; the forms and dashboards stay on Pixxi.
- The Pixxi host must be in `ARMOSPHERA_ONE_EGRESS_ALLOWLIST`.
