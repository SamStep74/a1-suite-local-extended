# Make integration

| | |
|---|---|
| **Pipeline key** | `make` |
| **Provider** | Make (Celonis) |
| **Category** | Automation |
| **Auth** | API token (or OAuth2) |
| **Hosts** | `eu1.make.com`, `us1.make.com`, `hooks.zapier.com` (Make webhooks) |
| **Source** | `server/crm-pipeline/integrations/make.js` |

## Role in the Pipeline

Make is the cross-tool orchestrator. Pipeline uses Make in two directions:

1. **Inbound** — Make custom webhooks hit
   `POST /api/crm/pipeline/events` with `{ connectorKey: "make", payload, ... }`
   and become Pipeline workflow triggers.
2. **Outbound** — Pipeline workflows can call `make.scenario.run` to fire a
   pre-built Make scenario with a JSON payload.

## Surface mapping

| Make | Pipeline |
|---|---|
| `GET /scenarios` | workflow inventory (read-only) |
| `GET /scenarios/{id}/logs` | recent run history (read-only) |
| `POST /scenarios/{id}/run` | invoked by `make.scenario.run` |
| Custom webhook | `POST /api/crm/pipeline/events` |

## Pipeline actions that call Make

- `make.scenario.run` — start a scenario by id with a JSON payload
- `make.hook.send` — POST to a Make Hook URL we stored on the integration row

## Sovereignty

- We store scenario ids, hook URLs, and the SHA-256 fingerprint of the
  latest payload. We **never** store scenario blueprints or Make account
  credentials in plaintext.
- The Make hosts must be in `ARMOSPHERA_ONE_EGRESS_ALLOWLIST`.
