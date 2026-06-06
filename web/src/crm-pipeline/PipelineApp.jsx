// A1 CRM Pipeline — main UI shell
//
// Mounts under `/app/crm` and adds a "AI Pipeline" tab strip that owns:
//   - Deals kanban + list
//   - Deal detail drawer
//   - Contacts / Companies tables
//   - Unified inbox (calls · sms · whatsapp · email)
//   - Sequence builder
//   - Workflow editor
//   - Forecast
//   - AI signals
//   - Integrations grid (10 cards)
//
// All ten connector cards share the same `IntegrationCard` component so the
// visual style stays uniform — a deliberate nod to the Pipedrive marketplace
// grid. Status / environment / last sync / last health are read from
// `/api/crm/pipeline/integrations`.

import React, { useState, useEffect, useCallback } from "react";

import IntegrationsGrid from "./IntegrationsGrid.jsx";
import DealsBoard from "./DealsBoard.jsx";
import ContactsTable from "./ContactsTable.jsx";
import CompaniesTable from "./CompaniesTable.jsx";
import UnifiedInbox from "./UnifiedInbox.jsx";
import SequenceBuilder from "./SequenceBuilder.jsx";
import WorkflowEditor from "./WorkflowEditor.jsx";
import ForecastReport from "./ForecastReport.jsx";
import AISignals from "./AISignals.jsx";

const TABS = [
  { key: "deals",         label: "Deals",         component: DealsBoard },
  { key: "contacts",      label: "Contacts",      component: ContactsTable },
  { key: "companies",     label: "Companies",     component: CompaniesTable },
  { key: "inbox",         label: "Inbox",         component: UnifiedInbox },
  { key: "sequences",     label: "Sequences",     component: SequenceBuilder },
  { key: "workflows",     label: "Workflows",     component: WorkflowEditor },
  { key: "forecast",      label: "Forecast",      component: ForecastReport },
  { key: "ai",            label: "AI signals",    component: AISignals },
  { key: "integrations",  label: "Integrations",  component: IntegrationsGrid }
];

function readActiveTab() {
  if (typeof window === "undefined") return "deals";
  const match = String(window.location.hash || "").match(/tab=([^&]+)/);
  return match ? match[1] : "deals";
}

function writeActiveTab(key) {
  if (typeof window === "undefined") return;
  const next = `#tab=${encodeURIComponent(key)}`;
  if (window.location.hash !== next) {
    window.history.replaceState(null, "", next);
  }
}

export default function PipelineApp({ api }) {
  const [activeTab, setActiveTab] = useState(readActiveTab);

  useEffect(() => {
    const onHash = () => setActiveTab(readActiveTab());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const select = useCallback((key) => {
    setActiveTab(key);
    writeActiveTab(key);
  }, []);

  const Active = TABS.find(t => t.key === activeTab)?.component || DealsBoard;

  return (
    <section className="crm-pipeline" aria-label="A1 CRM Pipeline">
      <header className="crm-pipeline-head">
        <div>
          <span className="section-label">A1 CRM · AI section</span>
          <h2>Pipeline</h2>
        </div>
        <p className="crm-pipeline-blurb">
          Native, sovereign sales engagement. Built on the Pipedrive pattern,
          with ten integration cards feeding contacts, deals, activities,
          conversations, sequences, and workflows. All data stays on your
          server; outbound calls are gated by the sovereign allowlist.
        </p>
      </header>
      <nav className="crm-pipeline-tabs" role="tablist">
        {TABS.map(tab => (
          <button
            key={tab.key}
            role="tab"
            aria-selected={activeTab === tab.key}
            className={`crm-pipeline-tab ${activeTab === tab.key ? "is-active" : ""}`}
            onClick={() => select(tab.key)}
          >
            {tab.label}
          </button>
        ))}
      </nav>
      <div className="crm-pipeline-tab-body">
        <Active api={api} />
      </div>
    </section>
  );
}
