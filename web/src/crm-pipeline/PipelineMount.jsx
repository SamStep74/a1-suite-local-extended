// PipelineMount — non-invasive glue for wiring the Pipeline tab into the
// existing /app/crm main.jsx page without editing the 12k-line file.
//
// M1: caller is expected to render this component from a small "AI Pipeline"
// panel inside the CRM section, e.g. by adding a single block at the bottom
// of the existing CRM suite-app-anchor:
//
//     {selectedApp === "crm" && <PipelineMount api={api} />}
//
// M2: integrate as a tab strip alongside the existing CrmQuotesPanel /
// CrmDealsBoard / CrmQuoteForm / CrmActivityPanel, and add ?tab=pipeline to
// the CRM deep-link router.

import React from "react";
import PipelineApp from "./PipelineApp.jsx";

export default function PipelineMount({ api }) {
  return <PipelineApp api={api} />;
}
