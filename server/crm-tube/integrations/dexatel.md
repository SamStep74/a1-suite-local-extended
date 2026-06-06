# Dexatel integration

| | |
|---|---|
| **Tube key** | `dexatel` |
| **Provider** | Dexatel |
| **Category** | Messaging |
| **Auth** | API token (header `Dexatel-Token`) |
| **Hosts** | `api.dexatel.com` |
| **Source** | `server/crm-tube/integrations/dexatel.js` |

## Role in the Tube

Dexatel is the SMS / OTP / voice channel. Tube uses it for
transactional notifications (appointment reminders, payment promises,
OTP) and to capture inbound SMS replies into the unified inbox.

## Surface mapping

| Dexatel | Tube |
|---|---|
| `POST /v1/send/sms` | `tube_activities` (kind=sms, direction=outbound) |
| `POST /v1/send/voice` | `tube_activities` (kind=call, direction=outbound) |
| `GET /v1/messages` | `tube_activities` (kind=sms, DLR + inbound) |
| `GET /v1/balance` | displayed on the card |

## Tube actions that call Dexatel

- `dexatel.sms.send` — from a workflow action or a deal drawer
- `dexatel.otp.send` — for passwordless login
- `dexatel.voice.send` — voice notification

## Webhooks

Dexatel posts DLR + inbound SMS events to a configured URL. The Tube
verifies the HMAC-SHA256 signature on the body using the per-integration
shared secret before the body touches the DB.

## Sovereignty

- The default posture is **opt-out** of message-body mirroring. Operators
  can opt in per org if they need local copies of the conversation text.
- The Dexatel host must be in `ARMOSPHERA_ONE_EGRESS_ALLOWLIST`.
