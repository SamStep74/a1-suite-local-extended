# A1 CRM Pipeline — Scaffolding (M1)

This document is the **code map** for the M1 scaffold. Read
[`INTEGRATION-PLAN.md`](./INTEGRATION-PLAN.md) first for the architecture;
this file is "where the code went" + how to finish the wiring in M2.

---

## 1. What landed in M1

- 1 new module under the existing CRM suite app: **`crm-pipeline`**
  (mounted at `/app/crm` → "AI section" → "Pipeline" tab strip).
- 1 SQL migration with 14 new tables.
- 1 connector registry (10 entries, all first-party).
- 1 sync engine (pull / push / webhook / health-check).
- 10 connector `.js` modules + 10 connector `.md` docs.
- 10 connector card `.jsx` UIs (one per tool) + 1 generic `IntegrationCard`.
- 8 tab placeholders (Deals, Contacts, Companies, Inbox, Sequences,
  Workflows, Forecast, AI signals) + 1 main `PipelineApp` shell.
- 1 non-invasive `PipelineMount` glue component.

Nothing in this PR is **on by default** — every card sits in
`status='planned'` and no outbound HTTP is permitted until the operator
adds the connector host to `ARMOSPHERA_ONE_EGRESS_ALLOWLIST`.

---

## 2. File map

```
a1-suite-local-extended/
├── docs/crm-pipeline/
│   ├── INTEGRATION-PLAN.md         ← architecture + design
│   └── SCAFFOLDING.md              ← this file
├── server/crm-pipeline/
│   ├── pipeline-app.js             ← HTTP route handlers
│   ├── pipeline-db.js              ← DB access for the new tables
│   ├── sync.js                     ← pull / push / webhook engine
│   ├── registry.js                 ← connector registry (10 entries)
│   ├── migrations/
│   │   └── 001-pipeline.sql        ← 14 new tables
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
│   ├── PipelineMount.jsx           ← non-invasive glue for main.jsx
│   ├── DealsBoard.jsx              ← kanban + list
│   ├── ContactsTable.jsx
│   ├── CompaniesTable.jsx
│   ├── UnifiedInbox.jsx
│   ├── SequenceBuilder.jsx
│   ├── WorkflowEditor.jsx
│   ├── ForecastReport.jsx
│   ├── AISignals.jsx
│   ├── IntegrationsGrid.jsx
│   └── integrations/
│       ├── IntegrationCard.jsx     ← generic chrome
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
```

The two existing files (`server/app.js` and `web/src/main.jsx`) are
intentionally **not modified** in M1 — they are huge and the wiring
is small enough to land in M2 as a single targeted diff.

---

## 3. How to wire it (M2)

### 3.1 Server

1. Apply the migration:
   - In `server/db.js`, add `migrate('./crm-pipeline/migrations/001-pipeline.sql')`
     to the existing migration runner (mirrors how the base suite applies
     the workspace migration).
2. Mount the routes:
   - In `server/app.js` (or the existing `server/index.js`), import
     `mountPipelineRoutes` from `./crm-pipeline/pipeline-app.js` and call:
     ```js
     mountPipelineRoutes(app, { db });
     ```
   - The function registers 13 routes under `/api/crm/pipeline/*`. They
     use the same `app.auth` + `requireAppAccess(user, "crm")` pattern as
     the rest of the suite.

### 3.2 Web

1. Mount the Pipeline under the existing CRM app anchor. In
   `web/src/main.jsx`, after the existing `crmLeadData` /
   `crmForecastData` / `crmQuotes` / `crmActivities` blocks, add:
   ```jsx
   {selectedApp === "crm" && <PipelineMount api={api} />}
   ```
2. (Optional, recommended) Add a top-tab strip to the existing CRM
   section: "Overview · Quotes · Pipeline · AI". The "Pipeline" tab
   mounts `<PipelineApp api={api} />` and the others keep the existing
   behaviour. M2 will land the tab-strip in a single ~20-line diff.

---

## 4. Test it (M1 manual smoke)

After M2 wires the routes:

```bash
# 1. Pipeline home
curl -s http://127.0.0.1:4100/api/crm/pipeline | jq

# 2. List the 10 cards (all should be status=planned)
curl -s http://127.0.0.1:4100/api/crm/pipeline/integrations | jq '.connectors | length'

# 3. Health check Apollo (without an API key — should fail closed)
curl -s -X POST http://127.0.0.1:4100/api/crm/pipeline/integrations/apollo/health-check | jq

# 4. Configure Apollo (provide a real API key)
curl -s -X POST http://127.0.0.1:4100/api/crm/pipeline/integrations/apollo/configure \
  -H 'content-type: application/json' \
  -d '{"secret":"YOUR_API_KEY"}' | jq

# 5. Health check again (should be ok=true with a real latency)
curl -s -X POST http://127.0.0.1:4100/api/crm/pipeline/integrations/apollo/health-check | jq
```

The same shape works for all 10 connectors. The M1 sync engine is a
no-op — M2 will populate the rows.

---

## 5. What is NOT in M1 (intentional)

These are listed here so a code reviewer can quickly see what's M2/M3 work:

- Real Apollo / Surfe / CloudTalk / Respond.io / Dexatel / Make /
  Webflow / Closely / Instantly / Pixxi API calls (M2).
- Per-tool webhook signature verification (M2).
- Drag-drop kanban for the DealsBoard (M2).
- Sequence step editor (M2).
- Workflow trigger / condition / action editor (M3).
- AI signals worker (M3).
- Multi-pipeline switcher (M3).
- Data subject export / delete cascading to per-tool external ids (M3).
- Tests (M2 — Vitest, following the test/ folder convention of the base
  suite).

---

## 6. Sovereignty posture (M1 default)

- `ARMOSPHERA_ONE_ALLOW_EGRESS=0` is the default. Every connector host
  must be in `ARMOSPHERA_ONE_EGRESS_ALLOWLIST` before a `status` can flip
  to `connected`.
- All secrets are stored as `secret_hash` (sha256) + `secret_fingerprint`
  (12-char prefix). Plaintext is never persisted.
- `pipeline_audit_log` is append-only and indexed by `(org_id, target_type,
  target_id, occurred_at)` for fast per-integration audit export.
- No third-party SDKs are pulled in — every integration is a 50- to
  120-line `fetch` wrapper.
