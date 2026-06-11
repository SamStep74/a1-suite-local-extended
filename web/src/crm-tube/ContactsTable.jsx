// ContactsTable v0.5 — searchable + filterable table with
// multi-select + bulk actions (enrich, add to sequence).
//
// Bulk actions POST to the same connector endpoints the
// IntegrationsGrid exposes; the route layer is responsible
// for honouring the per-org `outboundNetwork` flag.

import React, { useEffect, useMemo, useState, useCallback } from "react";

export default function ContactsTable({ api }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [scoreBucket, setScoreBucket] = useState("all");
  const [sortBy, setSortBy] = useState("score_desc");
  const [selected, setSelected] = useState(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkResult, setBulkResult] = useState(null);

  useEffect(() => {
    api("/api/crm/tube/contacts?limit=500")
      .then(data => setRows(data.contacts))
      .catch(err => setError(String(err && err.message || err)));
  }, []);

  const sources = useMemo(() => {
    const s = new Set();
    for (const r of rows || []) if (r.source) s.add(r.source);
    return Array.from(s).sort();
  }, [rows]);

  const filtered = useMemo(() => {
    if (!rows) return [];
    let out = rows.slice();
    if (search) {
      const q = search.toLowerCase();
      out = out.filter(c =>
        (c.full_name || "").toLowerCase().includes(q) ||
        (c.first_name || "").toLowerCase().includes(q) ||
        (c.last_name || "").toLowerCase().includes(q) ||
        (c.email || "").toLowerCase().includes(q) ||
        (c.organization_name || "").toLowerCase().includes(q) ||
        (c.title || "").toLowerCase().includes(q)
      );
    }
    if (sourceFilter !== "all") out = out.filter(c => (c.source || "manual") === sourceFilter);
    if (scoreBucket !== "all") {
      out = out.filter(c => {
        const s = Number(c.lead_score || 0);
        if (scoreBucket === "hot")      return s >= 80;
        if (scoreBucket === "warm")     return s >= 50 && s < 80;
        if (scoreBucket === "cold")     return s < 50;
        return true;
      });
    }
    out.sort((a, b) => {
      switch (sortBy) {
        case "score_desc": return (Number(b.lead_score) || 0) - (Number(a.lead_score) || 0);
        case "score_asc":  return (Number(a.lead_score) || 0) - (Number(b.lead_score) || 0);
        case "name":       return (a.full_name || "").localeCompare(b.full_name || "");
        case "company":    return (a.organization_name || "").localeCompare(b.organization_name || "");
        default: return 0;
      }
    });
    return out;
  }, [rows, search, sourceFilter, scoreBucket, sortBy]);

  const toggleAll = useCallback(() => {
    setSelected(prev => {
      const next = new Set(prev);
      if (filtered.every(c => next.has(c.id))) {
        for (const c of filtered) next.delete(c.id);
      } else {
        for (const c of filtered) next.add(c.id);
      }
      return next;
    });
  }, [filtered]);

  const toggleOne = useCallback((id) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  async function bulkEnrich() {
    if (selected.size === 0) return;
    setBulkBusy(true); setBulkResult(null);
    try {
      const r = await api("/api/crm/tube/contacts/enrich", {
        method: "POST",
        body: { contactIds: Array.from(selected) }
      });
      setBulkResult({ kind: "enrich", summary: r });
    } catch (err) {
      setBulkResult({ kind: "enrich", error: String(err && err.message || err) });
    } finally {
      setBulkBusy(false);
    }
  }

  async function bulkAddToSequence() {
    if (selected.size === 0) return;
    setBulkBusy(true); setBulkResult(null);
    try {
      const r = await api("/api/crm/tube/sequences/enroll", {
        method: "POST",
        body: { contactIds: Array.from(selected) }
      });
      setBulkResult({ kind: "sequence", summary: r });
    } catch (err) {
      setBulkResult({ kind: "sequence", error: String(err && err.message || err) });
    } finally {
      setBulkBusy(false);
    }
  }

  if (error) return <div className="crm-tube-error" role="alert">{error}</div>;
  if (!rows) return <div className="crm-tube-loading">Loading contacts…</div>;
  if (rows.length === 0) {
    return <p className="muted">No contacts yet. Connect Apollo or Surfe on the Integrations tab to start populating.</p>;
  }

  const allSelected = filtered.length > 0 && filtered.every(c => selected.has(c.id));

  return (
    <div className="crm-contacts">
      <div className="crm-contacts-toolbar">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, email, company, title…"
          aria-label="Search contacts"
          className="crm-contacts-search"
        />
        <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} aria-label="Source">
          <option value="all">All sources</option>
          {sources.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <select value={scoreBucket} onChange={(e) => setScoreBucket(e.target.value)} aria-label="Lead score">
          <option value="all">All scores</option>
          <option value="hot">Hot (≥80)</option>
          <option value="warm">Warm (50–79)</option>
          <option value="cold">Cold (&lt;50)</option>
        </select>
        <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} aria-label="Sort by">
          <option value="score_desc">Score · high to low</option>
          <option value="score_asc">Score · low to high</option>
          <option value="name">Name</option>
          <option value="company">Company</option>
        </select>
        <span className="muted">{filtered.length} of {rows.length}</span>
        {selected.size > 0 && (
          <div className="crm-contacts-bulk" role="group" aria-label="Bulk actions">
            <span className="muted">{selected.size} selected</span>
            <button onClick={bulkEnrich} disabled={bulkBusy}>Enrich</button>
            <button onClick={bulkAddToSequence} disabled={bulkBusy}>Add to sequence</button>
            <button onClick={() => setSelected(new Set())}>Clear</button>
          </div>
        )}
      </div>

      {bulkResult && (
        <div className={`crm-contacts-bulk-result ${bulkResult.error ? "is-error" : ""}`} role="status">
          {bulkResult.error
            ? <p><strong>Bulk {bulkResult.kind} failed:</strong> {bulkResult.error}</p>
            : <p><strong>Bulk {bulkResult.kind}:</strong> {JSON.stringify(bulkResult.summary)}</p>
          }
        </div>
      )}

      <table className="crm-tube-table">
        <thead>
          <tr>
            <th scope="col">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={toggleAll}
                aria-label="Select all visible contacts"
              />
            </th>
            <th scope="col">Name</th>
            <th scope="col">Email</th>
            <th scope="col">Phone</th>
            <th scope="col">Title</th>
            <th scope="col">Company</th>
            <th scope="col">Source</th>
            <th scope="col">Score</th>
          </tr>
        </thead>
        <tbody>
          {filtered.length === 0
            ? <tr><td colSpan={8} className="muted">No contacts match the filter.</td></tr>
            : filtered.map(c => (
                <tr key={c.id} className={selected.has(c.id) ? "is-selected" : ""}>
                  <td>
                    <input
                      type="checkbox"
                      checked={selected.has(c.id)}
                      onChange={() => toggleOne(c.id)}
                      aria-label={`Select ${c.full_name || c.email || c.id}`}
                    />
                  </td>
                  <td>{c.full_name || `${c.first_name || ""} ${c.last_name || ""}`.trim() || "—"}</td>
                  <td>{c.email || "—"}</td>
                  <td>{c.phone || "—"}</td>
                  <td>{c.title || "—"}</td>
                  <td>{c.organization_name || "—"}</td>
                  <td><code>{c.source || "manual"}</code></td>
                  <td>{c.lead_score ?? "—"}</td>
                </tr>
              ))
          }
        </tbody>
      </table>
    </div>
  );
}
