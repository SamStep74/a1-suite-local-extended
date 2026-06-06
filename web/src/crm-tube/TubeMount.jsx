// TubeMount — non-invasive glue for wiring the Tube tab into the
// existing /app/crm main.jsx page without editing the 12k-line file.
//
// M1: caller is expected to render this component from a small "AI Tube"
// panel inside the CRM section, e.g. by adding a single block at the bottom
// of the existing CRM suite-app-anchor:
//
//     {selectedApp === "crm" && <TubeMount api={api} />}
//
// M2: integrate as a tab strip alongside the existing CrmQuotesPanel /
// CrmDealsBoard / CrmQuoteForm / CrmActivityPanel, and add ?tab=tube to
// the CRM deep-link router.

import React from "react";
import TubeApp from "./TubeApp.jsx";

export default function TubeMount({ api }) {
  return <TubeApp api={api} />;
}
