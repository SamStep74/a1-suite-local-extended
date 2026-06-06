# Instantly integration

| | |
|---|---|
| **Pipeline key** | `instantly` |
| **Provider** | Instantly.ai |
| **Category** | Outreach |
| **Auth** | API key (Bearer) |
| **Hosts** | `api.instantly.ai` |
| **Source** | `server/crm-pipeline/integrations/instantly.js` |

## Role in the Pipeline

Instantly is the cold-email engine. Pipeline uses it for outbound email
sequences at scale: every campaign, enrollment, and reply is mirrored
into the Pipeline so the operator sees the outreach side of every deal
on the same activity timeline as calls, SMS, and WhatsApp.

## Surface mapping

| Instantly | Pipeline |
|---|---|
| `GET /v1/campaigns` | `pipeline_sequences` |
| `GET /v1/campaigns/{id}/replies` | `pipeline_activities` (kind=email, direction=inbound) |
| `GET /v1/accounts/warmup` | health / warmup state (displayed on the card) |
| `POST /v1/campaigns/{id}/leads` | invoked by `instantly.campaign.enroll` |

## Pipeline actions that call Instantly

- `instantly.campaign.enroll` — enroll a contact in an Instantly campaign
- `instantly.lead.status.set` — push lead status back to Instantly

## Webhooks

Instantly posts reply / lead-status events. The Pipeline accepts them on
`POST /api/crm/pipeline/integrations/instantly/webhook` and creates
`pipeline_activities` rows.

## Sovereignty

- Email bodies stay on Instantly unless the operator explicitly opts in
  to mirror them locally (per org).
- The Instantly host must be in `ARMOSPHERA_ONE_EGRESS_ALLOWLIST`.
