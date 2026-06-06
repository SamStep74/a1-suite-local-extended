// ForecastReport — weighted pipeline forecast by stage probability and
// source-of-deal attribution (which integration sourced each deal).
// M1 stub: per-stage totals. M2 adds the chart + drill-down by source.

import React, { useEffect, useState } from "react";

function amd(value) { return `${Number(value || 0).toLocaleString("hy-AM")} AMD`; }

export default function ForecastReport({ api }) {
  const [deals, setDeals] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api("/api/crm/pipeline/deals?limit=200&status=open")
      .then(data => setDeals(data.deals))
      .catch(err => setError(String(err && err.message || err)));
  }, []);

  if (error) return <div className="crm-pipeline-error" role="alert">{error}</div>;
  if (!deals) return <div className="crm-pipeline-loading">Loading forecast…</div>;

  const bySource = new Map();
  for (const deal of deals) {
    const src = deal.source || "manual";
    const cur = bySource.get(src) || { source: src, count: 0, value: 0, weighted: 0 };
    cur.count += 1;
    cur.value += Number(deal.value) || 0;
    cur.weighted += (Number(deal.value) || 0) * (Number(deal.stage_probability) || 0) / 100;
    bySource.set(src, cur);
  }
  const totals = Array.from(bySource.values()).sort((a, b) => b.weighted - a.weighted);
  const grandValue = totals.reduce((s, x) => s + x.value, 0);
  const grandWeighted = totals.reduce((s, x) => s + x.weighted, 0);

  return (
    <div className="crm-pipeline-forecast">
      <header><h3>Forecast · open pipeline</h3></header>
      <p className="muted">Weighted by stage probability. Per-source attribution shows which integrations are sourcing real revenue.</p>
      <table className="crm-pipeline-table">
        <thead>
          <tr><th>Source</th><th>Deals</th><th>Pipeline value</th><th>Weighted forecast</th></tr>
        </thead>
        <tbody>
          {totals.map(row => (
            <tr key={row.source}>
              <td><code>{row.source}</code></td>
              <td>{row.count}</td>
              <td>{amd(row.value)}</td>
              <td><strong>{amd(Math.round(row.weighted))}</strong></td>
            </tr>
          ))}
          <tr>
            <td><strong>Total</strong></td>
            <td><strong>{deals.length}</strong></td>
            <td><strong>{amd(grandValue)}</strong></td>
            <td><strong>{amd(Math.round(grandWeighted))}</strong></td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
