// CloudTalk card — two-field credentials (apiKeyId + apiSecret).
import React, { useState } from "react";

export default function CloudTalkCard({ def, api, onChange, onAction, busy }) {
  const [apiKeyId, setApiKeyId] = useState("");
  const [apiSecret, setApiSecret] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function connect() {
    if (!apiKeyId || !apiSecret) { setError("Both fields are required"); return; }
    setSaving(true); setError("");
    try {
      await api(`/api/crm/pipeline/integrations/cloudtalk/configure`, {
        method: "POST",
        body: { secret: `${apiKeyId}:${apiSecret}`, config: { apiKeyId } }
      });
      setApiKeyId(""); setApiSecret("");
      if (onChange) await onChange();
    } catch (err) {
      setError(String(err && err.message || err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="crm-integration-card-actions">
      <input type="text" value={apiKeyId} onChange={e => setApiKeyId(e.target.value)} placeholder="CloudTalk API key id" autoComplete="off" />
      <input type="password" value={apiSecret} onChange={e => setApiSecret(e.target.value)} placeholder="CloudTalk API secret" autoComplete="off" />
      {error && <p className="crm-integration-card-error">{error}</p>}
      <div className="crm-integration-card-buttons">
        <button className="mini-action" type="button" disabled={saving} onClick={connect}>{saving ? "Saving" : "Connect"}</button>
        <button className="ghost" type="button" disabled={busy === "health"} onClick={() => onAction("health")}>{busy === "health" ? "Testing" : "Test"}</button>
        <button className="ghost" type="button" disabled={busy === "sync"}   onClick={() => onAction("sync")}>{busy === "sync" ? "Syncing" : "Sync now"}</button>
      </div>
    </div>
  );
}
