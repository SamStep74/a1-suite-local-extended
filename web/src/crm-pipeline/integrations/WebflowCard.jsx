// Webflow card — single API token.
import React, { useState } from "react";

export default function WebflowCard({ def, api, onChange, onAction, busy }) {
  const [apiToken, setApiToken] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function connect() {
    if (!apiToken) { setError("API token is required"); return; }
    setSaving(true); setError("");
    try {
      await api(`/api/crm/pipeline/integrations/webflow/configure`, {
        method: "POST",
        body: { secret: apiToken, config: {} }
      });
      setApiToken("");
      if (onChange) await onChange();
    } catch (err) {
      setError(String(err && err.message || err));
    } finally { setSaving(false); }
  }

  return (
    <div className="crm-integration-card-actions">
      <input type="password" value={apiToken} onChange={e => setApiToken(e.target.value)} placeholder="Webflow API token" autoComplete="off" />
      {error && <p className="crm-integration-card-error">{error}</p>}
      <div className="crm-integration-card-buttons">
        <button className="mini-action" type="button" disabled={saving} onClick={connect}>{saving ? "Saving" : "Connect"}</button>
        <button className="ghost" type="button" disabled={busy === "health"} onClick={() => onAction("health")}>{busy === "health" ? "Testing" : "Test"}</button>
        <button className="ghost" type="button" disabled={busy === "sync"}   onClick={() => onAction("sync")}>{busy === "sync" ? "Syncing" : "Sync now"}</button>
      </div>
    </div>
  );
}
