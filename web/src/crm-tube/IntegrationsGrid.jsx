// Integrations tab — renders the 10 connector cards in a responsive grid.
// Each card delegates to its own component for the configure / health / sync
// buttons so the card styles stay uniform and per-tool logic is isolated.

import React, { useEffect, useState } from "react";

import IntegrationCard from "./integrations/IntegrationCard.jsx";
import ApolloCard from "./integrations/ApolloCard.jsx";
import CloudTalkCard from "./integrations/CloudTalkCard.jsx";
import RespondIoCard from "./integrations/RespondIoCard.jsx";
import SurfeCard from "./integrations/SurfeCard.jsx";
import DexatelCard from "./integrations/DexatelCard.jsx";
import MakeCard from "./integrations/MakeCard.jsx";
import WebflowCard from "./integrations/WebflowCard.jsx";
import CloselyCard from "./integrations/CloselyCard.jsx";
import InstantlyCard from "./integrations/InstantlyCard.jsx";
import PixxiCard from "./integrations/PixxiCard.jsx";

const TOOL_CARDS = [
  { key: "apollo", Component: ApolloCard },
  { key: "cloudtalk", Component: CloudTalkCard },
  { key: "respond-io", Component: RespondIoCard },
  { key: "surfe", Component: SurfeCard },
  { key: "dexatel", Component: DexatelCard },
  { key: "make", Component: MakeCard },
  { key: "webflow", Component: WebflowCard },
  { key: "closely", Component: CloselyCard },
  { key: "instantly", Component: InstantlyCard },
  { key: "pixxi", Component: PixxiCard }
];

export default function IntegrationsGrid({ api }) {
  const [connectors, setConnectors] = useState(null);
  const [error, setError] = useState("");

  async function refresh() {
    try {
      const data = await api("/api/crm/tube/integrations");
      setConnectors(data.connectors);
    } catch (err) {
      setError(String(err && err.message || err));
    }
  }

  useEffect(() => { refresh(); }, []);

  if (error) return <div className="crm-tube-error" role="alert">Integrations failed to load: {error}</div>;
  if (!connectors) return <div className="crm-tube-loading">Loading 10 integrations…</div>;

  return (
    <div className="crm-tube-integrations">
      <div className="crm-tube-integrations-head">
        <h3>Connect your sales stack</h3>
        <p>
          Ten integrations are scaffolded. Each card shows status, last health
          check, and a one-click path to configure, test, and sync. All traffic
          is sovereign — the host must be in <code>ARMOSPHERA_ONE_EGRESS_ALLOWLIST</code> before
          <code> status </code> can move from <code>planned</code> to <code>connected</code>.
        </p>
      </div>
      <div className="crm-tube-integrations-grid">
        {TOOL_CARDS.map(({ key, Component }) => {
          const def = connectors.find(c => c.key === key);
          return (
            <IntegrationCard
              key={key}
              def={def}
              api={api}
              onChange={refresh}
              ToolCard={Component}
            />
          );
        })}
      </div>
    </div>
  );
}
