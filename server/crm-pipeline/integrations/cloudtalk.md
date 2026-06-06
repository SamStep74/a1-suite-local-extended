# CloudTalk integration

| | |
|---|---|
| **Pipeline key** | `cloudtalk` |
| **Provider** | CloudTalk |
| **Category** | Calling |
| **Auth** | API key id + API secret (Basic auth) |
| **Hosts** | `my.cloudtalk.cz`, `api.cloudtalk.io` |
| **Source** | `server/crm-pipeline/integrations/cloudtalk.js` |

## Role in the Pipeline

CloudTalk is the call center. Pipeline records every CloudTalk call against
the matched contact and deal as a `pipeline_activities` row of `kind=call`.
Click-to-call from a deal drawer uses the `cloudtalk.call.start` action.

## Surface mapping

| CloudTalk | Pipeline |
|---|---|
| `GET /v1/Calls` | `pipeline_activities` (kind=call) |
| `GET /v1/Calls/{id}/Recording` | `pipeline_activities.recording_url` |
| `GET /v1/Contacts` | `pipeline_contacts` (cloudtalk mirror) |

## Pipeline actions that call CloudTalk

- `cloudtalk.call.start` — click-to-call from a deal drawer
- `cloudtalk.contact.upsert` — sync contact up to CloudTalk
- `cloudtalk.recording.fetch` — pull the recording URL after a call

## Webhooks

CloudTalk posts events to a configured URL. The Pipeline accepts them on
`POST /api/crm/pipeline/integrations/cloudtalk/webhook`:

- `call.finished` → `pipeline_activities` (completed, with duration)
- `call.missed` → `pipeline_activities` (status=missed)
- `call.recording.ready` → update `recording_url` on the activity

## Sovereignty

- Recordings are NOT mirrored. We store only the public CloudTalk recording
  URL, never the audio bytes.
- The contact mirror is opt-in per org (default: opt-out).
- The CloudTalk hosts must be in `ARMOSPHERA_ONE_EGRESS_ALLOWLIST`.
