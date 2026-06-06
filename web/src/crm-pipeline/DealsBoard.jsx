// DealsBoard — kanban + list view of pipeline_deals, grouped by stage.
// M2: native HTML5 drag-drop to move a deal between stages.
//      POSTs /api/crm/pipeline/deals/:id/stage with the new stageId.
//      The route is the same one the M1 backend exposed.
//
// M3 will swap this for a richer DnD lib + a list/board toggle.

import React, { useEffect, useState, useCallback } from "react";

function amd(value) { return `${Number(value || 0).toLocaleString("hy-AM")} AMD`; }

export default function DealsBoard({ api }) {
  const [pipelines, setPipelines] = useState(null);
  const [deals, setDeals] = useState(null);
  const [error, setError] = useState("");
  const [busyDealId, setBusyDealId] = useState("");
  const [draggingDealId, setDraggingDealId] = useState("");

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

  const moveDeal = useCallback(async (dealId, stageId) => {
    setBusyDealId(dealId);
    try {
      await api(`/api/crm/pipeline/deals/${encodeURIComponent(dealId)}/stage`, {
        method: "POST",
        body: { stageId }
      });
      await refresh();
    } catch (err) {
      setError(String(err && err.message || err));
    } finally {
      setBusyDealId("");
    }
  }, [api]);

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
        <div
          className="crm-deals-column"
          key={stage.id}
          onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; }}
          onDrop={async (e) => {
            e.preventDefault();
            const dealId = e.dataTransfer.getData("text/plain") || draggingDealId;
            if (!dealId || dealId === "") return;
            setDraggingDealId("");
            await moveDeal(dealId, stage.id);
          }}
        >
          <header className="crm-deals-column-head" style={{ borderColor: stage.color || "#94a3b8" }}>
            <strong>{stage.name}</strong>
            <span className="muted">{stage.deals.length} · {amd(stage.deals.reduce((sum, d) => sum + (Number(d.value) || 0), 0))}</span>
          </header>
          {stage.deals.length === 0
            ? <p className="muted crm-deals-empty">Drop a deal here</p>
            : stage.deals.map(deal => (
              <article
                key={deal.id}
                className={`crm-deal-card ${busyDealId === deal.id ? "is-busy" : ""} ${draggingDealId === deal.id ? "is-dragging" : ""}`}
                draggable={true}
                onDragStart={(e) => {
                  e.dataTransfer.setData("text/plain", deal.id);
                  e.dataTransfer.effectAllowed = "move";
                  setDraggingDealId(deal.id);
                }}
                onDragEnd={() => setDraggingDealId("")}
              >
                <strong>{deal.title}</strong>
                <p className="muted">{deal.organization_name || deal.contact_name || "—"}</p>
                <p><strong>{amd(deal.value)}</strong></p>
                {busyDealId === deal.id && <small className="muted">Moving…</small>}
              </article>
            ))}
        </div>
      ))}
    </div>
  );
}
