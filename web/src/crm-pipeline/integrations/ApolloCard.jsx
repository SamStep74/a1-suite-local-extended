// Apollo card — single API key field.
import React, { useState } from "react";

export default function ApolloCard({ def, api, onChange, onAction, busy }) {
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function connect() {
    if (!apiKey) {
      setError("API key is required");
      return;
    }
    setSaving(true); setError("");
    try {
      await api(`/api/crm/pipeline/integrations/apollo/configure`, {
        method: "POST",
        body: { secret: apiKey, config: {} }
      });
      setApiKey("");
      if (onChange) await onChange();
    } catch (err) {
      setError(String(err && err.message || err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="crm-integration-card-actions">
      <input
        type="password"
        value={apiKey}
        onChange={e => setApiKey(e.target.value)}
        placeholder="Apollo API key (x-api-key)"
        autoComplete="off"
      />
      {error && <p className="crm-integration-card-error">{error}</p>}
      <div className="crm-integration-card-buttons">
        <button className="mini-action" type="button" disabled={saving} onClick={connect}>{saving ? "Saving" : "Connect"}</button>
        <button className="ghost" type="button" disabled={busy === "health"} onClick={() => onAction("health")}>{busy === "health" ? "Testing" : "Test"}</button>
        <button className="ghost" type="button" disabled={busy === "sync"}   onClick={() => onAction("sync")}>{busy === "sync" ? "Syncing" : "Sync now"}</button>
      </div>
    </div>
  );
}
