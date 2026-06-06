// Integrations tab — renders the 10 connector cards in a responsive grid.
// Each card delegates to its own component for the configure / health / sync
// buttons so the card styles stay uniform and per-tool logic is isolated.

import React, { useEffect, useState } from "react";

import IntegrationCard from "./integrations/IntegrationCard.jsx";

const TOOL_CARDS = [
  { key: "apollo",      Component: require("./integrations/ApolloCard.jsx").default },
  { key: "cloudtalk",   Component: require("./integrations/CloudTalkCard.jsx").default },
  { key: "respond-io",  Component: require("./integrations/RespondIoCard.jsx").default },
  { key: "surfe",       Component: require("./integrations/SurfeCard.jsx").default },
  { key: "dexatel",     Component: require("./integrations/DexatelCard.jsx").default },
  { key: "make",        Component: require("./integrations/MakeCard.jsx").default },
  { key: "webflow",     Component: require("./integrations/WebflowCard.jsx").default },
  { key: "closely",     Component: require("./integrations/CloselyCard.jsx").default },
  { key: "instantly",   Component: require("./integrations/InstantlyCard.jsx").default },
  { key: "pixxi",       Component: require("./integrations/PixxiCard.jsx").default }
];

export default function IntegrationsGrid({ api }) {
  const [connectors, setConnectors] = useState(null);
  const [error, setError] = useState("");

  async function refresh() {
    try {
      const data = await api("/api/crm/pipeline/integrations");
      setConnectors(data.connectors);
    } catch (err) {
      setError(String(err && err.message || err));
    }
  }

  useEffect(() => { refresh(); }, []);

  if (error) return <div className="crm-pipeline-error" role="alert">Integrations failed to load: {error}</div>;
  if (!connectors) return <div className="crm-pipeline-loading">Loading 10 integrations…</div>;

  return (
    <div className="crm-pipeline-integrations">
      <div className="crm-pipeline-integrations-head">
        <h3>Connect your sales stack</h3>
        <p>
          Ten integrations are scaffolded. Each card shows status, last health
          check, and a one-click path to configure, test, and sync. All traffic
          is sovereign — the host must be in <code>ARMOSPHERA_ONE_EGRESS_ALLOWLIST</code> before
          <code> status </code> can move from <code>planned</code> to <code>connected</code>.
        </p>
      </div>
      <div className="crm-pipeline-integrations-grid">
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
