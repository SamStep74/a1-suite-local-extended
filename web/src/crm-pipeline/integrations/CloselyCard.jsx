// Closely card — OAuth2 access token paste (M2: full flow).
import React, { useState } from "react";

export default function CloselyCard({ def, api, onChange, onAction, busy }) {
  const [accessToken, setAccessToken] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function connect() {
    if (!accessToken) { setError("Access token is required"); return; }
    setSaving(true); setError("");
    try {
      await api(`/api/crm/pipeline/integrations/closely/configure`, {
        method: "POST",
        body: { secret: accessToken, config: {} }
      });
      setAccessToken("");
      if (onChange) await onChange();
    } catch (err) {
      setError(String(err && err.message || err));
    } finally { setSaving(false); }
  }

  return (
    <div className="crm-integration-card-actions">
      <p className="muted">OAuth2 — paste an access token (M2: full flow).</p>
      <input type="password" value={accessToken} onChange={e => setAccessToken(e.target.value)} placeholder="Closely OAuth access token" autoComplete="off" />
      {error && <p className="crm-integration-card-error">{error}</p>}
      <div className="crm-integration-card-buttons">
        <button className="mini-action" type="button" disabled={saving} onClick={connect}>{saving ? "Saving" : "Connect"}</button>
        <button className="ghost" type="button" disabled={busy === "health"} onClick={() => onAction("health")}>{busy === "health" ? "Testing" : "Test"}</button>
        <button className="ghost" type="button" disabled={busy === "sync"}   onClick={() => onAction("sync")}>{busy === "sync" ? "Syncing" : "Sync now"}</button>
      </div>
    </div>
  );
}
