// WorkflowEditor — trigger / condition / action builder.
// M1 stub: list of available actions across the 10 integrations.
// M2: visual builder with the existing `pipeline_workflows` table.

import React from "react";

const TRIGGERS = [
  { key: "deal.stage.enter",   label: "Deal enters a stage" },
  { key: "deal.created",       label: "Deal created" },
  { key: "contact.enriched",   label: "Contact enriched" },
  { key: "activity.logged",    label: "Activity logged" },
  { key: "webhook.received",   label: "Webhook received" }
];

const ACTIONS = [
  { key: "apollo.contact.enrich",   tool: "apollo" },
  { key: "cloudtalk.call.start",    tool: "cloudtalk" },
  { key: "respond-io.message.send", tool: "respond-io" },
  { key: "surfe.contact.enrich",    tool: "surfe" },
  { key: "dexatel.sms.send",        tool: "dexatel" },
  { key: "make.scenario.run",       tool: "make" },
  { key: "webflow.cms.update",      tool: "webflow" },
  { key: "closely.sequence.enroll", tool: "closely" },
  { key: "instantly.campaign.enroll", tool: "instantly" },
  { key: "pixxi.lead.status.set",   tool: "pixxi" }
];

export default function WorkflowEditor() {
  return (
    <div className="crm-pipeline-workflows">
      <header><h3>Workflows</h3></header>
      <p className="muted">Visual workflow editor lands in M3. For now, here's the full library of triggers and actions the editor will compose:</p>

      <section>
        <h4>Triggers</h4>
        <ul className="crm-pipeline-capabilities">
          {TRIGGERS.map(t => <li key={t.key}><code>{t.key}</code> <span className="muted">{t.label}</span></li>)}
        </ul>
      </section>
      <section>
        <h4>Actions</h4>
        <ul className="crm-pipeline-capabilities">
          {ACTIONS.map(a => <li key={a.key}><code>{a.key}</code> <span className="muted">via {a.tool}</span></li>)}
        </ul>
      </section>
    </div>
  );
}
