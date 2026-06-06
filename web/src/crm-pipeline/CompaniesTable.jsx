// CompaniesTable — read-only list of pipeline_organizations.
// M1 stub. M2 adds inline company.enrich from Apollo / Surfe, 360 drawer
// with linked deals + contacts.

import React, { useEffect, useState } from "react";

export default function CompaniesTable({ api }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api("/api/crm/pipeline/organizations?limit=200")
      .then(data => setRows(data.organizations))
      .catch(err => setError(String(err && err.message || err)));
  }, []);

  if (error) return <div className="crm-pipeline-error" role="alert">{error}</div>;
  if (!rows)  return <div className="crm-pipeline-loading">Loading companies…</div>;
  if (rows.length === 0) {
    return <p className="muted">No companies yet. Connect Apollo or Webflow to start populating.</p>;
  }

  return (
    <table className="crm-pipeline-table">
      <thead>
        <tr><th>Name</th><th>Domain</th><th>Industry</th><th>Size</th><th>Country</th><th>Phone</th><th>Source</th></tr>
      </thead>
      <tbody>
        {rows.map(o => (
          <tr key={o.id}>
            <td>{o.name}</td>
            <td>{o.domain || "—"}</td>
            <td>{o.industry || "—"}</td>
            <td>{o.size || "—"}</td>
            <td>{o.country || "—"}</td>
            <td>{o.phone || "—"}</td>
            <td><code>{o.source || "manual"}</code></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
