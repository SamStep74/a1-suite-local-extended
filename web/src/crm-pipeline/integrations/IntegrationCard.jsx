// Generic integration card. Renders the same chrome for all 10 tools and
// delegates the per-tool "Connect / Test / Sync" affordances to the tool's
// own card component (which calls the same shared API endpoints).

import React, { useState } from "react";

const STATUS_PILL = {
  planned:   { label: "Planned",   className: "pill pill-muted" },
  connected: { label: "Connected", className: "pill pill-success" },
  paused:    { label: "Paused",    className: "pill pill-warning" },
  error:     { label: "Error",     className: "pill pill-error" }
};

export default function IntegrationCard({ def, api, onChange, ToolCard }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  if (!def) return null;
  const pill = STATUS_PILL[def.status] || STATUS_PILL.planned;

  async function run(action) {
    if (busy) return;
    setBusy(action); setError("");
    try {
      const path = {
        health: `/api/crm/pipeline/integrations/${def.key}/health-check`,
        sync:   `/api/crm/pipeline/integrations/${def.key}/sync`,
        push:   `/api/crm/pipeline/integrations/${def.key}/push`
      }[action];
      await api(path, { method: "POST", body: action === "sync" ? {} : {} });
      if (onChange) await onChange();
    } catch (err) {
      setError(String(err && err.message || err));
    } finally {
      setBusy("");
    }
  }

  return (
    <article className="crm-integration-card">
      <header className="crm-integration-card-head">
        <div className="crm-integration-card-title">
          <strong>{def.displayName}</strong>
          <span className="muted">{def.category} · {def.provider}</span>
        </div>
        <span className={pill.className}>{pill.label}</span>
      </header>
      <p className="crm-integration-card-desc">{def.description}</p>
      <ul className="crm-integration-card-meta">
        <li><span className="muted">Auth</span> <code>{def.authType}</code></li>
        <li><span className="muted">Host</span> <code>{def.hostAllowlist}</code></li>
        <li>
          <span className="muted">Last health</span>{" "}
          {def.lastHealthAt ? `${def.lastHealthAt.slice(0, 19).replace("T", " ")} (${def.lastHealthLatency || 0}ms)` : "—"}
        </li>
        <li>
          <span className="muted">Last sync</span>{" "}
          {def.lastSyncAt ? def.lastSyncAt.slice(0, 19).replace("T", " ") : "—"}
        </li>
      </ul>
      <div className="crm-integration-card-capabilities">
        {def.capabilities.map(cap => <code key={cap} className="chip">{cap}</code>)}
      </div>
      {error && <p className="crm-integration-card-error" role="alert">{error}</p>}
      <ToolCard
        def={def}
        api={api}
        onChange={onChange}
        onAction={run}
        busy={busy}
      />
    </article>
  );
}
