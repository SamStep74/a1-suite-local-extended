// DealsBoard — kanban + list view of pipeline_deals, grouped by stage.
// M1 stub: fetches /api/crm/pipeline and /api/crm/pipeline/deals and renders
// a basic read-only board. Drag-drop + create deal form land in M2.

import React, { useEffect, useState } from "react";

function amd(value) { return `${Number(value || 0).toLocaleString("hy-AM")} AMD`; }

export default function DealsBoard({ api }) {
  const [pipelines, setPipelines] = useState(null);
  const [deals, setDeals] = useState(null);
  const [error, setError] = useState("");

  async function refresh() {
    try {
      const [p, d] = await Promise.all([
        api("/api/crm/pipeline"),
        api("/api/crm/pipeline/deals?limit=200")
      ]);
      setPipelines(p.pipelines);
      setDeals(d.deals);
    } catch (err) {
      setError(String(err && err.message || err));
    }
  }

  useEffect(() => { refresh(); }, []);

  if (error) return <div className="crm-pipeline-error" role="alert">{error}</div>;
  if (!pipelines || !deals) return <div className="crm-pipeline-loading">Loading deals…</div>;

  const stages = pipelines.flatMap(p => p.stages.map(s => ({ ...s, pipelineName: p.name })));
  const byStage = new Map(stages.map(s => [s.id, { ...s, deals: [] }]));
  for (const deal of deals) {
    if (byStage.has(deal.stage_id)) byStage.get(deal.stage_id).deals.push(deal);
  }

  return (
    <div className="crm-deals-board" role="region" aria-label="Deals board">
      {Array.from(byStage.values()).map(stage => (
        <div className="crm-deals-column" key={stage.id}>
          <header className="crm-deals-column-head" style={{ borderColor: stage.color || "#94a3b8" }}>
            <strong>{stage.name}</strong>
            <span className="muted">{stage.deals.length} · {amd(stage.deals.reduce((sum, d) => sum + (Number(d.value) || 0), 0))}</span>
          </header>
          {stage.deals.length === 0
            ? <p className="muted crm-deals-empty">No deals in this stage yet.</p>
            : stage.deals.map(deal => (
              <article key={deal.id} className="crm-deal-card">
                <strong>{deal.title}</strong>
                <p className="muted">{deal.organization_name || deal.contact_name || "—"}</p>
                <p><strong>{amd(deal.value)}</strong></p>
              </article>
            ))}
        </div>
      ))}
    </div>
  );
}
