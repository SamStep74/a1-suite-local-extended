# Closely integration

| | |
|---|---|
| **Pipeline key** | `closely` |
| **Provider** | Closely |
| **Category** | Outreach |
| **Auth** | OAuth2 (Authorization Code + refresh) |
| **Hosts** | `api.closely.com` |
| **Source** | `server/crm-pipeline/integrations/closely.js` |

## Role in the Pipeline

Closely is one of the two outreach engines (alongside Instantly). It
specialises in LinkedIn-first multichannel sequences. Pipeline uses
Closely for the LinkedIn-heavy campaigns and Instantly for cold email
campaigns — they coexist and the operator picks per sequence.

## Surface mapping

| Closely | Pipeline |
|---|---|
| `GET /v1/campaigns` | `pipeline_sequences` |
| `GET /v1/activities` | `pipeline_activities` (kind=linkedin|email) |
| `GET /v1/replies` | `pipeline_activities` (kind=email, direction=inbound) |
| `POST /v1/campaigns/{id}/enroll` | invoked by `closely.sequence.enroll` |

## Pipeline actions that call Closely

- `closely.sequence.enroll` — enroll a contact in a Closely campaign
- `closely.lead.status.set` — push lead status back to Closely

## Webhooks

Closely posts activity / reply events. The Pipeline accepts them on
`POST /api/crm/pipeline/integrations/closely/webhook` and creates
`pipeline_activities` rows.

## Sovereignty

- We store campaign/sequence definitions, enrollment state, and reply
  activity references. The actual LinkedIn and email bodies stay on
  Closely's infrastructure.
- The Closely host must be in `ARMOSPHERA_ONE_EGRESS_ALLOWLIST`.
