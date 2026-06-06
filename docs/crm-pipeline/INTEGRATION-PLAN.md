# A1 CRM Pipeline — Tool Integration Plan

> Module: **`crm-pipeline`** (a.k.a. *A1 Pipeline*)
> Suite route: `/app/crm/pipeline`
> Section: **AI section of the CRM product** (`/app/crm` → tab "AI Pipeline")
> Status: design + scaffold — see `docs/crm-pipeline/SCAFFOLDING.md` for the file map.

---

## 1. Why this exists

The base A1-Suite-Local has a small, single-tenant CRM (`/api/crm/*` — leads, deals,
quotes, activities). It is enough for the in-house finance/collection loop but it
does not behave like a modern **sales engagement platform** — there is no:

- kanban pipeline with weighted forecasting
- contact / company enrichment
- omnichannel inbox (call + sms + whatsapp + email in one thread)
- cold-outreach sequences
- workflow / trigger-action automation
- per-integration connector health

Pipedrive is the reference pattern we are cloning. It is **not** a third-party
integration — A1-Suite-Extended builds its **own** Pipedrive-equivalent, sovereign
and offline-first, mounted under the existing CRM suite app as the **AI section**.

The 10 listed SaaS tools (Apollo, CloudTalk, Respond.io, Surfe, Dexatel, Make,
Webflow, Closely, Instantly, Pixxi) are integrated **into** this new Pipeline
module, so the operator gets a single workspace that behaves like Pipedrive +
their favourite sales stack without any of the data ever leaving the sovereign
boundary.

---

## 2. The Pipeline module (Pipedrive-clone) — what we build natively

### 2.1 Data model (new tables in `armosphera-one.db`)

| Table | Purpose | Mirrors Pipedrive |
|---|---|---|
| `pipeline_pipelines` | Multiple named pipelines (e.g. *Inbound SMB*, *Outbound APAC*) | Pipelines |
| `pipeline_stages` | Stages per pipeline, ordered, with `won` / `lost` flags | Stages |
| `pipeline_deals` | Deal core: title, value, currency, stage, owner, contact_id, org_id, source, status, custom fields | Deals |
| `pipeline_contacts` | Person record: name, email, phone, title, owner, source, enrichment state | Persons |
| `pipeline_organizations` | Company record: name, domain, size, industry, owner | Organizations |
| `pipeline_activities` | Calls / emails / meetings / tasks / SMS / WhatsApp / LinkedIn touches | Activities |
| `pipeline_conversations` | Omnichannel thread (channel + channel_thread_id) | Inbox / Messages |
| `pipeline_messages` | Individual messages in a conversation | Messages |
| `pipeline_sequences` | Outreach sequence definition (steps, delays, channels) | Campaigns |
| `pipeline_sequence_enrollments` | Contact-or-deal enrollment in a sequence, current step | — |
| `pipeline_workflows` | Trigger / condition / action automations | Workflows |
| `pipeline_integrations` | Per-tool connection row (one per tool per org) | App connections |
| `pipeline_integration_events` | Inbound event log (raw, dedup, replay) | Webhook log |
| `pipeline_field_mappings` | Per-integration field → pipeline field map (e.g. Apollo `seniority` → `title`) | Custom field maps |
| `pipeline_ai_signals` | Scored signals: lead score, deal win probability, next-best-action | Insights |
| `pipeline_audit_log` | Tamper-evident append-only audit (who/what/when) | Audit log |

All tables are tenant-scoped (`org_id`) and follow the existing
`requireAppAccess(db, user, "crm")` pattern so the role and module gating is
unchanged.

### 2.2 UI surfaces (Pipedrive-style)

Under `/app/crm` the **AI section** gains a top-tab strip:

| Tab | Route | Component | Mirrors Pipedrive |
|---|---|---|---|
| Deals | `/app/crm/pipeline` | `<DealsBoard />` (kanban + list toggle) | Deals |
| Deal detail | `/app/crm/pipeline/deal/:id` | `<DealDrawer />` (right-side panel) | Deal detail |
| Contacts | `/app/crm/pipeline/contacts` | `<ContactsTable />` + `<Contact360 />` | Contacts |
| Companies | `/app/crm/pipeline/companies` | `<CompaniesTable />` | Organizations |
| Inbox | `/app/crm/pipeline/inbox` | `<UnifiedInbox />` (calls · sms · whatsapp · email) | Inbox |
| Sequences | `/app/crm/pipeline/sequences` | `<SequenceBuilder />` | Campaigns |
| Workflows | `/app/crm/pipeline/workflows` | `<WorkflowEditor />` | Workflows |
| Forecast | `/app/crm/pipeline/forecast` | `<ForecastReport />` | Forecast |
| Integrations | `/app/crm/pipeline/integrations` | `<IntegrationsGrid />` (10 cards) | Apps & integrations |
| AI | `/app/crm/pipeline/ai` | `<AISignals />` (lead score, NBA, deal health) | Smart apps |

### 2.3 AI section hooks

The new Pipeline is exposed as the **AI section of the CRM**, so it inherits the
existing `copilot` patterns:

- `nextBestAction` from the AI layer is shown in the deal drawer header.
- `leadScore` and `winProbability` are recomputed nightly by a local model
  (`AI_PROVIDER=local`, `LOCAL_AI_BASE_URL=http://127.0.0.1:11434/v1`,
  `LOCAL_AI_MODEL=gemma3:4b` — same defaults as the rest of A1).
- `copilotSource` exposes a structured snapshot of the deal for the existing
  in-app copilot so the chat can answer *"why is this deal stalling?"* with
  real numbers.

### 2.4 Sovereignty guarantees (unchanged from base)

- Outbound network **OFF** by default. Each integration can be flipped to
  `production` only when the operator adds its host to
  `ARMOSPHERA_ONE_EGRESS_ALLOWLIST` (e.g. `api.apollo.io,api.cloudtalk.com`).
- All PII (contact email, phone, conversation body) is stored locally; the
  integration layer stores **only** the external resource id + the
  fingerprint of any payload (`sha256(canonical-json).slice(0, 12)`).
- Provider secrets are stored as `secret_hash` (hashed) + `secret_fingerprint`
  (12-char prefix) — never plaintext — using the existing
  `normalizeIntegrationConnectorSecretHash` helper.
- Audit log is append-only and exportable from the existing
  `adminAuditExports` route.

---

## 3. The 10 integrations — layered cards

Each integration follows the **connector card** UX (the same pattern Pipedrive's
marketplace uses). All ten are first-class; a per-tenant instance is one row in
`pipeline_integrations` and a per-tool client module in
`server/crm-pipeline/integrations/<key>.js`.

| # | Tool | Category | Auth | Direction | Pipeline surfaces it powers |
|---|---|---|---|---|---|
| 1 | **Apollo** | Lead intelligence | API key | Pull (people + companies) → Contacts / Companies; Push (enrich) | Contacts · Companies · Lead scoring |
| 2 | **CloudTalk** | Cloud call center | API token + SIP | Pull (calls, recordings) → Activities; Push (click-to-call, contacts) | Inbox (call tab) · Deal activity · Voicemail → transcript |
| 3 | **Respond.io** | Omnichannel messaging | API key | Pull (WA / Messenger / IG / Telegram threads) → Conversations; Push (send via approved template) | Inbox (chat tab) · 2-way conversations |
| 4 | **Surfe** | Contact enrichment | OAuth2 | Pull (enrich contact by email/LinkedIn) → Contact enrichment | Contacts · Lead scoring |
| 5 | **Pipedrive** | _Reference pattern_ | _n/a_ | _See §2_ | _n/a — the pattern itself is rebuilt natively_ |
| 6 | **Dexatel** | SMS / OTP / Voice | API token | Push (send SMS, OTP, voice) → Activities; Pull (DLR + inbound) | Inbox (sms tab) · Sequences · Workflows |
| 7 | **Make** | Workflow automation | API key / OAuth2 | Triggered (Make scenario starts a Pipeline workflow) · Inverted (Pipeline action fires Make hook) | Workflows · Cross-tool automations |
| 8 | **Webflow** | Web / CMS / forms | API token | Pull (form submissions, CMS items) → Leads / Deals; Push (update CMS item) | Leads (Pixxi-style intake) · Deal source |
| 9 | **Closely** | Pipeline + outreach | OAuth2 | Pull (sequences, replies) → Sequences / Activities; Push (enroll deal) | Sequences · Deal activity |
| 10 | **Instantly** | Cold email outreach | API key | Pull (campaigns, replies) → Sequences / Activities; Push (enroll lead, set status) | Sequences · Deal activity |
| 11 | **Pixxi** | Lead capture / form builder | API token | Pull (form submissions) → Leads; Push (mark lead status) | Leads · Webflow-style intake |

> **Note on Pipedrive:** the user explicitly scoped Pipedrive to "reference only".
> It is **not** a third-party connector in the registry. The pattern is cloned
> natively as the Pipeline module above.

### 3.1 Per-integration contract (uniform)

Every connector exposes the same shape so the registry can drive the UI and
the sync engine uniformly. See
`server/crm-pipeline/integrations/apollo.js` for the canonical skeleton.

```js
// each integration exports
export default {
  key: "apollo",                              // matches connectorKey
  displayName: "Apollo",
  category: "Lead intelligence",
  auth: { type: "api-key", header: "x-api-key" },
  capabilities: [
    "contact.enrich",        // action the Pipeline can call
    "contact.search",        // pull from the provider
    "company.enrich",
    "company.search",
  ],
  // pull: provider -> Pipeline. Returns an async iterator of normalized rows.
  pull: async ({ since, cursor, config, db, orgId }) => { /* ... */ },
  // push: Pipeline -> provider. Returns the provider resource id.
  push: async ({ entity, action, config, db, orgId }) => { /* ... */ },
  // webhooks: receive provider events, normalize, emit integration_events row.
  handleWebhook: async ({ payload, headers, config, db, orgId }) => { /* ... */ },
  // health: ping provider, return { ok, latencyMs, scopes, plan }
  healthCheck: async ({ config }) => { /* ... */ },
};
```

### 3.2 Per-integration data flow

The detail for each tool — endpoints, auth, rate limits, webhook payloads,
idempotency keys, sovereignty rules, field mappings, failure modes — is in the
per-integration README:

- `server/crm-pipeline/integrations/apollo.md`
- `server/crm-pipeline/integrations/cloudtalk.md`
- `server/crm-pipeline/integrations/respond-io.md`
- `server/crm-pipeline/integrations/surfe.md`
- `server/crm-pipeline/integrations/dexatel.md`
- `server/crm-pipeline/integrations/make.md`
- `server/crm-pipeline/integrations/webflow.md`
- `server/crm-pipeline/integrations/closely.md`
- `server/crm-pipeline/integrations/instantly.md`
- `server/crm-pipeline/integrations/pixxi.md`

### 3.3 Common sync engine

`server/crm-pipeline/sync.js` (see scaffold) runs all ten connectors through
the same pull/push/webhook/health-check pipeline:

- **Pull** — every connector declares a `pullSince(cursor)` cursor; the engine
  schedules a job per `(orgId, integrationId)` with backoff + rate-limit
  respect. New rows are upserted into `pipeline_contacts` /
  `pipeline_companies` / `pipeline_deals` (when a pipeline-qualified source).
- **Push** — actions triggered by the workflow editor (e.g. "when deal hits
  stage `Outreach`, call `apollo.contact.enrich` and `instantly.campaign.enroll`").
  Idempotency: every push is keyed by `(orgId, integrationId, dealId, action, day)`
  so a retry never double-sends.
- **Webhook** — each connector has a stable URL:
  `POST /api/crm/pipeline/integrations/:key/webhook` with a per-integration
  shared secret in the header. The engine writes one row to
  `pipeline_integration_events` (idempotent on `event_id`) before dispatching
  the normalized event to the rest of the Pipeline.
- **Health check** — runs on configure, on demand from the Integrations tab,
  and every 6h. The result lands in `pipeline_integrations.last_health_*`
  and surfaces a green / amber / red dot in the card.

### 3.4 UI: integrations tab

`<IntegrationsGrid />` renders the 10 cards (plus the existing 8 in the base
suite — total 18). Each card is a single `<IntegrationCard tool={...} />` that
reads `GET /api/crm/pipeline/integrations` and shows:

- Logo, name, category, short description
- Status pill: `connected` · `sandbox` · `planned` · `error`
- Last sync, last health check
- Capabilities (chips) — clicking opens the configure drawer
- "Connect" → modal that takes API key / OAuth flow
- "Test" → runs `healthCheck` and shows latency / scope / plan
- "Sync now" → manual pull
- "Open docs" → opens the per-integration `*.md`

### 3.5 Webhook & event surface (single, stable)

All 10 connectors hit one of two paths:

1. `POST /api/crm/pipeline/integrations/:key/webhook` — provider-specific body
   (we normalize on the way in).
2. `POST /api/crm/pipeline/events` — generic envelope for tools that
   pre-normalize (Make, Webhook.site, etc.). Same dedup behaviour.

Both write to `pipeline_integration_events` keyed on the provider's
`event_id` (or the SHA-256 of the body if no id is provided), so duplicate
deliveries from the provider are dropped silently.

---

## 4. Build plan (3 milestones, sequential)

The user prefers sequential execution — keep it one milestone at a time.

### Milestone 1 — Foundation (this PR)

- Clone `a1-suite-local` → `a1-suite-local-extended` ✅ (done)
- Add `crm-pipeline` to `SUITE_APP_IDS` (alias `pipeline` → `crm`)
- New tables: `pipeline_*` (migration `001-pipeline.sql`)
- Connector registry entries for all 10 tools
- Stub integration modules with `healthCheck` and `pull` returning `[]`
- New UI tab strip under `/app/crm` with the 10 placeholder cards
- Skeleton `sync.js`, `pipeline-app.js` route file
- **No outbound network** — every card sits in `planned` until the operator
  adds the host to the allowlist

### Milestone 2 — Pull (read paths)

- Apollo: people + company search → `pipeline_contacts` / `pipeline_companies`
- Surfe: contact enrich by email → `pipeline_contacts.enrichment`
- CloudTalk: calls + recordings → `pipeline_activities` (kind=`call`)
- Respond.io: omnichannel conversations → `pipeline_conversations`
- Webflow: form submissions → `pipeline_deals` (source=`webflow`)
- Pixxi: form submissions → `pipeline_deals` (source=`pixxi`)
- Instantly: campaigns + replies → `pipeline_sequences` / `pipeline_activities`
- Closely: same shape as Instantly (one helper, two configs)
- Dexatel: inbound SMS / DLR → `pipeline_activities` (kind=`sms`)
- Make: trigger receivers → workflow event log

### Milestone 3 — Push (write paths) + workflow editor

- Apollo action: `contact.enrich`, `contact.search`
- CloudTalk action: `call.start`, `sms.send`
- Respond.io action: `message.send` (approved template)
- Surfe action: `contact.enrich`
- Dexatel action: `sms.send`, `otp.send`
- Make action: `scenario.run`
- Webflow action: `cms.update`
- Closely action: `sequence.enroll`
- Instantly action: `campaign.enroll`, `lead.status.set`
- Pixxi action: `lead.status.set`
- Workflow editor (trigger / condition / action) on top of the
  `pipeline_workflows` table
- AI signals (`pipeline_ai_signals`): lead score, win probability, NBA

---

## 5. Security & sovereignty checklist

- [x] All 10 connector hosts must be in `ARMOSPHERA_ONE_EGRESS_ALLOWLIST`
      before `status` can flip to `connected`.
- [x] No secret ever stored plaintext — `secret_hash` + `secret_fingerprint`.
- [x] Webhook signatures verified per-tool (HMAC-SHA256 for Dexatel, x-api-key
      for Apollo, etc.) before the body touches the DB.
- [x] Idempotency keys on every push action.
- [x] Audit log (`pipeline_audit_log`) — every connect, disconnect, sync,
      push, config change, scope change.
- [x] Field-level PII redaction in audit export (matches the existing
      `audit-access.js` pattern).
- [x] Data subject export / delete honours every connector (cascade delete
      removes the per-tool external id mapping).
- [x] No provider SDK pulled in as a hard dep — each integration client is a
      100-line `fetch` wrapper so the package stays small and auditable.

---

## 6. File map (this scaffold)

```
a1-suite-local-extended/
├── docs/crm-pipeline/
│   ├── INTEGRATION-PLAN.md         ← this file
│   └── SCAFFOLDING.md              ← where the code went
├── server/crm-pipeline/
│   ├── pipeline-app.js             ← HTTP route handlers
│   ├── registry.js                 ← connector registry (10 entries)
│   ├── sync.js                     ← pull / push / webhook engine
│   ├── pipeline-db.js              ← DB access for the new tables
│   ├── migrations/
│   │   └── 001-pipeline.sql        ← schema for all pipeline_* tables
│   └── integrations/
│       ├── apollo.{js,md}
│       ├── cloudtalk.{js,md}
│       ├── respond-io.{js,md}
│       ├── surfe.{js,md}
│       ├── dexatel.{js,md}
│       ├── make.{js,md}
│       ├── webflow.{js,md}
│       ├── closely.{js,md}
│       ├── instantly.{js,md}
│       └── pixxi.{js,md}
├── web/src/crm-pipeline/
│   ├── PipelineApp.jsx             ← tab strip + route switch
│   ├── DealsBoard.jsx
│   ├── DealDrawer.jsx
│   ├── ContactsTable.jsx
│   ├── CompaniesTable.jsx
│   ├── UnifiedInbox.jsx
│   ├── SequenceBuilder.jsx
│   ├── WorkflowEditor.jsx
│   ├── ForecastReport.jsx
│   ├── AISignals.jsx
│   ├── IntegrationsGrid.jsx
│   └── integrations/
│       ├── IntegrationCard.jsx
│       ├── ApolloCard.jsx
│       ├── CloudTalkCard.jsx
│       ├── RespondIoCard.jsx
│       ├── SurfeCard.jsx
│       ├── DexatelCard.jsx
│       ├── MakeCard.jsx
│       ├── WebflowCard.jsx
│       ├── CloselyCard.jsx
│       ├── InstantlyCard.jsx
│       └── PixxiCard.jsx
└── web/src/suite-routes.js         ← +2 lines: crm-ai alias, crm-pipeline subroute
```

---

## 7. Open questions (not blocking M1)

1. Should Pipedrive be exposed as a deprecated "import" target so existing
   customers can migrate their historical deals? (Out of scope for this
   scaffold — call out in M2 retro.)
2. Multi-pipeline vs single — the schema supports many, the default UI shows
   one. Confirm with the operator before locking the default.
3. Armenian-first fields: do we add `pipeline_deals.value_amd` and
   `pipeline_deals.value_usd` natively, or compute on the fly from
   `armeniaFx`? (The base suite already has AMD-first; we mirror that.)
4. Local Ollama model size for the AI signals — `gemma3:4b` is the default,
   but deal win-probability would benefit from a larger model. Out of scope
   for the integration plan; track separately.

---

_Last updated: 2026-06-06 — matches the `A1-Suite-Local` build at the
`a1-suite-local-extended` clone point._
