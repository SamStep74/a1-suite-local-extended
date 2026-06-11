// DealsBoard v0.5 — kanban + list, with search, filter, and a
// deal-detail drawer. Drag-and-drop on the kanban; sorting + a
// quick search on the list. The drawer shows recent activity
// (calls / emails / meetings pulled from the unified inbox API).

import React, { useEffect, useMemo, useState, useCallback } from "react";

function amd(value) { return `${Number(value || 0).toLocaleString("hy-AM")} AMD`; }
function fmtDate(s) {
  if (!s) return "—";
  try { return new Date(s).toLocaleString(); } catch { return s; }
}

export default function DealsBoard({ api }) {
  const [tubes, setTubes] = useState(null);
  const [deals, setDeals] = useState(null);
  const [error, setError] = useState("");
  const [busyDealId, setBusyDealId] = useState("");
  const [draggingDealId, setDraggingDealId] = useState("");
  const [view, setView] = useState("kanban");                // "kanban" | "list"
  const [search, setSearch] = useState("");
  const [tubeFilter, setTubeFilter] = useState("all");
  const [stageFilter, setStageFilter] = useState("all");
  const [sortBy, setSortBy] = useState("value_desc");
  const [openDeal, setOpenDeal] = useState(null);            // deal detail drawer
  const [activities, setActivities] = useState(null);

  async function refresh() {
    try {
      const [p, d] = await Promise.all([
        api("/api/crm/tube"),
        api("/api/crm/tube/deals?limit=200")
      ]);
      setTubes(p.tubes);
      setDeals(d.deals);
    } catch (err) {
      setError(String(err && err.message || err));
    }
  }

  useEffect(() => { refresh(); }, []);

  const moveDeal = useCallback(async (dealId, stageId) => {
    setBusyDealId(dealId);
    try {
      await api(`/api/crm/tube/deals/${encodeURIComponent(dealId)}/stage`, {
        method: "POST", body: { stageId }
      });
      await refresh();
    } catch (err) {
      setError(String(err && err.message || err));
    } finally {
      setBusyDealId("");
    }
  }, [api]);

  async function openDealDrawer(deal) {
    setOpenDeal(deal);
    setActivities(null);
    try {
      // Pull a slim activity feed for the deal — the unified
      // inbox already filters by `entityType=tube_deal&id=...`.
      const r = await api(`/api/crm/tube/inbox?entityType=tube_deal&id=${encodeURIComponent(deal.id)}&limit=20`);
      setActivities(r.messages || []);
    } catch (err) {
      setActivities([]);
    }
  }

  const stages = useMemo(() => tubes ? tubes.flatMap(p => p.stages.map(s => ({ ...s, tubeName: p.name, tubeColor: p.color }))) : [], [tubes]);
  const byStage = useMemo(() => {
    const m = new Map(stages.map(s => [s.id, { ...s, deals: [] }]));
    for (const d of deals || []) if (m.has(d.stage_id)) m.get(d.stage_id).deals.push(d);
    return m;
  }, [stages, deals]);

  const filteredDeals = useMemo(() => {
    if (!deals) return [];
    let out = deals.slice();
    if (search) {
      const q = search.toLowerCase();
      out = out.filter(d =>
        (d.title || "").toLowerCase().includes(q) ||
        (d.organization_name || "").toLowerCase().includes(q) ||
        (d.contact_name || "").toLowerCase().includes(q)
      );
    }
    if (tubeFilter !== "all") out = out.filter(d => d.tube_id === tubeFilter);
    if (stageFilter !== "all") out = out.filter(d => d.stage_id === stageFilter);
    out.sort((a, b) => {
      switch (sortBy) {
        case "value_desc": return (Number(b.value) || 0) - (Number(a.value) || 0);
        case "value_asc":  return (Number(a.value) || 0) - (Number(b.value) || 0);
        case "newest":     return String(b.created_at || "").localeCompare(String(a.created_at || ""));
        case "oldest":     return String(a.created_at || "").localeCompare(String(b.created_at || ""));
        case "title":      return (a.title || "").localeCompare(b.title || "");
        default: return 0;
      }
    });
    return out;
  }, [deals, search, tubeFilter, stageFilter, sortBy]);

  if (error) return <div className="crm-tube-error" role="alert">{error}</div>;
  if (!tubes || !deals) return <div className="crm-tube-loading">Loading deals…</div>;

  return (
    <div className="crm-deals-board" role="region" aria-label="Deals board">
      <div className="crm-deals-toolbar">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search deals…"
          aria-label="Search deals"
          className="crm-deals-search"
        />
        <select value={tubeFilter} onChange={(e) => setTubeFilter(e.target.value)} aria-label="Filter by tube">
          <option value="all">All tubes</option>
          {tubes.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <select value={stageFilter} onChange={(e) => setStageFilter(e.target.value)} aria-label="Filter by stage">
          <option value="all">All stages</option>
          {stages.map(s => <option key={s.id} value={s.id}>{s.tubeName} · {s.name}</option>)}
        </select>
        <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} aria-label="Sort by">
          <option value="value_desc">Value · high to low</option>
          <option value="value_asc">Value · low to high</option>
          <option value="newest">Newest</option>
          <option value="oldest">Oldest</option>
          <option value="title">Title</option>
        </select>
        <div className="crm-deals-view-toggle" role="tablist" aria-label="View">
          <button role="tab" aria-selected={view === "kanban"} onClick={() => setView("kanban")}>Kanban</button>
          <button role="tab" aria-selected={view === "list"} onClick={() => setView("list")}>List</button>
        </div>
      </div>

      {view === "kanban" ? (
        <div className="crm-deals-kanban">
          {Array.from(byStage.values()).map(stage => (
            <div
              className="crm-deals-column"
              key={stage.id}
              onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; }}
              onDrop={async (e) => {
                e.preventDefault();
                const dealId = e.dataTransfer.getData("text/plain") || draggingDealId;
                if (!dealId) return;
                setDraggingDealId("");
                await moveDeal(dealId, stage.id);
              }}
            >
              <header className="crm-deals-column-head" style={{ borderColor: stage.color || "#94a3b8" }}>
                <strong>{stage.name}</strong>
                <span className="muted">{stage.deals.length} · {amd(stage.deals.reduce((sum, d) => sum + (Number(d.value) || 0), 0))}</span>
              </header>
              {stage.deals.length === 0
                ? <p className="muted crm-deals-empty">Drop a deal here</p>
                : stage.deals
                    .filter(d => !search || (d.title || "").toLowerCase().includes(search.toLowerCase()))
                    .map(deal => (
                  <article
                    key={deal.id}
                    className={`crm-deal-card ${busyDealId === deal.id ? "is-busy" : ""} ${draggingDealId === deal.id ? "is-dragging" : ""}`}
                    draggable={true}
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/plain", deal.id);
                      e.dataTransfer.effectAllowed = "move";
                      setDraggingDealId(deal.id);
                    }}
                    onDragEnd={() => setDraggingDealId("")}
                    onClick={() => openDealDrawer(deal)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") openDealDrawer(deal); }}
                  >
                    <strong>{deal.title}</strong>
                    <p className="muted">{deal.organization_name || deal.contact_name || "—"}</p>
                    <p><strong>{amd(deal.value)}</strong></p>
                    {busyDealId === deal.id && <small className="muted">Moving…</small>}
                  </article>
                ))
              }
            </div>
          ))}
        </div>
      ) : (
        <table className="crm-deals-list" aria-label="Deals list">
          <thead>
            <tr>
              <th scope="col">Title</th>
              <th scope="col">Org / Contact</th>
              <th scope="col">Tube · Stage</th>
              <th scope="col">Value</th>
              <th scope="col">Updated</th>
            </tr>
          </thead>
          <tbody>
            {filteredDeals.length === 0
              ? <tr><td colSpan={5} className="muted">No deals match the filter.</td></tr>
              : filteredDeals.map(deal => (
                  <tr key={deal.id} onClick={() => openDealDrawer(deal)} className="crm-deals-list-row">
                    <td>{deal.title}</td>
                    <td>{deal.organization_name || deal.contact_name || "—"}</td>
                    <td>
                      <span className="muted">{deal.tube_name || "—"}</span>
                      <span aria-hidden="true"> · </span>
                      {deal.stage_name || "—"}
                    </td>
                    <td><strong>{amd(deal.value)}</strong></td>
                    <td className="muted">{fmtDate(deal.updated_at)}</td>
                  </tr>
                ))}
          </tbody>
        </table>
      )}

      {openDeal ? (
        <div className="crm-deals-drawer" role="dialog" aria-label={`Deal ${openDeal.title}`} aria-modal="true">
          <div className="crm-deals-drawer-backdrop" onClick={() => setOpenDeal(null)} />
          <aside className="crm-deals-drawer-panel">
            <header>
              <h3>{openDeal.title}</h3>
              <button onClick={() => setOpenDeal(null)} aria-label="Close deal">×</button>
            </header>
            <dl className="crm-deals-drawer-meta">
              <dt>Value</dt><dd><strong>{amd(openDeal.value)}</strong></dd>
              <dt>Tube · Stage</dt><dd>{openDeal.tube_name || "—"} · {openDeal.stage_name || "—"}</dd>
              <dt>Org / Contact</dt><dd>{openDeal.organization_name || "—"} / {openDeal.contact_name || "—"}</dd>
              <dt>Owner</dt><dd>{openDeal.owner_name || "—"}</dd>
              <dt>Created</dt><dd>{fmtDate(openDeal.created_at)}</dd>
              <dt>Updated</dt><dd>{fmtDate(openDeal.updated_at)}</dd>
            </dl>
            <section>
              <h4>Recent activity</h4>
              {activities === null
                ? <p className="muted">Loading…</p>
                : activities.length === 0
                  ? <p className="muted">No calls / emails / meetings yet.</p>
                  : <ul className="crm-deals-drawer-activities">
                      {activities.map(a => (
                        <li key={a.id}>
                          <span className={`crm-channel crm-channel-${a.channel || "note"}`}>{a.channel || "note"}</span>
                          <span className="crm-deals-drawer-activity-subject">{a.subject || a.body || "—"}</span>
                          <span className="muted">{fmtDate(a.occurred_at || a.created_at)}</span>
                        </li>
                      ))}
                    </ul>
              }
            </section>
          </aside>
        </div>
      ) : null}
    </div>
  );
}
