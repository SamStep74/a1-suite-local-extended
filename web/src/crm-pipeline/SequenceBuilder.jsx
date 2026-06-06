// SequenceBuilder — outreach sequence editor (sends via Instantly / Closely).
// M1 stub: list sequences + create form. M2 adds the drag-drop step editor
// (email / sms / whatsapp / linkedin / wait / condition).

import React, { useState } from "react";

export default function SequenceBuilder({ api }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function create() {
    if (!name.trim()) return;
    setBusy(true); setError("");
    // M2: POST /api/crm/pipeline/sequences
    setBusy(false);
    setName("");
  }

  return (
    <div className="crm-pipeline-sequence">
      <header><h3>Sequences</h3></header>
      <p className="muted">Sequences are powered by Instantly and Closely. Connect one of them on the Integrations tab to start.</p>
      <div className="inline-form">
        <input value={name} onChange={e => setName(e.target.value)} placeholder="New sequence name" />
        <button className="mini-action" type="button" disabled={busy} onClick={create}>{busy ? "Creating" : "Create sequence"}</button>
      </div>
      {error && <p className="crm-pipeline-error" role="alert">{error}</p>}
      <p className="muted">Step editor lands in M2 (drag-drop email / sms / whatsapp / linkedin / wait / condition).</p>
    </div>
  );
}
