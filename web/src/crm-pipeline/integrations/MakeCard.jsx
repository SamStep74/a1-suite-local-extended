// Make card — API token + optional scenario / hook ids.
import React, { useState } from "react";

export default function MakeCard({ def, api, onChange, onAction, busy }) {
  const [apiToken, setApiToken] = useState("");
  const [region, setRegion] = useState("eu1");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function connect() {
    if (!apiToken) { setError("API token is required"); return; }
    setSaving(true); setError("");
    try {
      await api(`/api/crm/pipeline/integrations/make/configure`, {
        method: "POST",
        body: { secret: apiToken, config: { region } }
      });
      setApiToken("");
      if (onChange) await onChange();
    } catch (err) {
      setError(String(err && err.message || err));
    } finally { setSaving(false); }
  }

  return (
    <div className="crm-integration-card-actions">
      <input type="password" value={apiToken} onChange={e => setApiToken(e.target.value)} placeholder="Make API token" autoComplete="off" />
      <select value={region} onChange={e => setRegion(e.target.value)}>
        <option value="eu1">EU1 (eu1.make.com)</option>
        <option value="us1">US1 (us1.make.com)</option>
      </select>
      {error && <p className="crm-integration-card-error">{error}</p>}
      <div className="crm-integration-card-buttons">
        <button className="mini-action" type="button" disabled={saving} onClick={connect}>{saving ? "Saving" : "Connect"}</button>
        <button className="ghost" type="button" disabled={busy === "health"} onClick={() => onAction("health")}>{busy === "health" ? "Testing" : "Test"}</button>
        <button className="ghost" type="button" disabled={busy === "sync"}   onClick={() => onAction("sync")}>{busy === "sync" ? "Syncing" : "Sync now"}</button>
      </div>
    </div>
  );
}
