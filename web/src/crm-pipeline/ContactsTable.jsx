// ContactsTable — read-only list of pipeline_contacts.
// M1 stub. M2 adds inline enrich buttons, segment filters, 360 drawer.

import React, { useEffect, useState } from "react";

export default function ContactsTable({ api }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api("/api/crm/pipeline/contacts?limit=200")
      .then(data => setRows(data.contacts))
      .catch(err => setError(String(err && err.message || err)));
  }, []);

  if (error) return <div className="crm-pipeline-error" role="alert">{error}</div>;
  if (!rows)  return <div className="crm-pipeline-loading">Loading contacts…</div>;
  if (rows.length === 0) {
    return <p className="muted">No contacts yet. Connect Apollo or Surfe on the Integrations tab to start populating.</p>;
  }

  return (
    <table className="crm-pipeline-table">
      <thead>
        <tr><th>Name</th><th>Email</th><th>Phone</th><th>Title</th><th>Company</th><th>Source</th><th>Score</th></tr>
      </thead>
      <tbody>
        {rows.map(c => (
          <tr key={c.id}>
            <td>{c.full_name || `${c.first_name || ""} ${c.last_name || ""}`.trim() || "—"}</td>
            <td>{c.email || "—"}</td>
            <td>{c.phone || "—"}</td>
            <td>{c.title || "—"}</td>
            <td>{c.organization_name || "—"}</td>
            <td><code>{c.source || "manual"}</code></td>
            <td>{c.lead_score ?? "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
