# respond.io integration

| | |
|---|---|
| **Pipeline key** | `respond-io` |
| **Provider** | respond.io |
| **Category** | Messaging |
| **Auth** | API key (Bearer) |
| **Hosts** | `api.respond.io` |
| **Source** | `server/crm-pipeline/integrations/respond-io.js` |

## Role in the Pipeline

respond.io is the omnichannel messaging layer. Pipeline merges every
respond.io conversation into the unified inbox — WhatsApp, Messenger,
Instagram, and Telegram all become `pipeline_conversations` rows that the
operator can reply to from one place.

## Surface mapping

| respond.io | Pipeline |
|---|---|
| `GET /v1/contact` | `pipeline_contacts` (channel mapping) |
| `GET /v1/conversation` | `pipeline_conversations` |
| `GET /v1/message` | `pipeline_messages` |

## Pipeline actions that call respond.io

- `respond-io.message.send` — sends via an approved template (free-form
  replies go through the same operator-approval gate the base suite uses
  for `whatsapp-business` in `server/app.js`).
- `respond-io.contact.upsert` — sync contact up to respond.io.

## Webhooks

respond.io posts events to a configured URL:

- `message.created` → `pipeline_messages`
- `conversation.updated` → `pipeline_conversations`

## Sovereignty

- We never proxy media bytes — the message body is stored locally but
  attachments are referenced by URL only.
- The respond.io host must be in `ARMOSPHERA_ONE_EGRESS_ALLOWLIST`.
