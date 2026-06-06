# CloudTalk integration

| | |
|---|---|
| **Tube key** | `cloudtalk` |
| **Provider** | CloudTalk |
| **Category** | Calling |
| **Auth** | API key id + API secret (Basic auth) |
| **Hosts** | `my.cloudtalk.cz`, `api.cloudtalk.io` |
| **Source** | `server/crm-tube/integrations/cloudtalk.js` |

## Role in the Tube

CloudTalk is the call center. Tube records every CloudTalk call against
the matched contact and deal as a `tube_activities` row of `kind=call`.
Click-to-call from a deal drawer uses the `cloudtalk.call.start` action.

## Surface mapping

| CloudTalk | Tube |
|---|---|
| `GET /v1/Calls` | `tube_activities` (kind=call) |
| `GET /v1/Calls/{id}/Recording` | `tube_activities.recording_url` |
| `GET /v1/Contacts` | `tube_contacts` (cloudtalk mirror) |

## Tube actions that call CloudTalk

- `cloudtalk.call.start` — click-to-call from a deal drawer
- `cloudtalk.contact.upsert` — sync contact up to CloudTalk
- `cloudtalk.recording.fetch` — pull the recording URL after a call

## Webhooks

CloudTalk posts events to a configured URL. The Tube accepts them on
`POST /api/crm/tube/integrations/cloudtalk/webhook`:

- `call.finished` → `tube_activities` (completed, with duration)
- `call.missed` → `tube_activities` (status=missed)
- `call.recording.ready` → update `recording_url` on the activity

## Sovereignty

- Recordings are NOT mirrored. We store only the public CloudTalk recording
  URL, never the audio bytes.
- The contact mirror is opt-in per org (default: opt-out).
- The CloudTalk hosts must be in `ARMOSPHERA_ONE_EGRESS_ALLOWLIST`.
