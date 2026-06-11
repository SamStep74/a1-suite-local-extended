// SequenceBuilder v0.5 — multi-step sequence editor with
// conditional branching. Steps are linear by default; a
// `condition` step splits the flow into "true" / "false" branches.
// Step types:
//   - email (subject + body, send via Instantly / Closely)
//   - sms   (text only, send via Dexatel / CloudTalk)
//   - wait  (hours)
//   - condition (if/else, branching to step ids)
//   - linkedin (manual task — for the operator to send a
//               connection request / message themselves)

import React, { useEffect, useState, useCallback, useMemo } from "react";

const STEP_TYPES = [
  { key: "email",     label: "Email",     icon: "✉" },
  { key: "sms",       label: "SMS",       icon: "📱" },
  { key: "wait",      label: "Wait",      icon: "⏱" },
  { key: "condition", label: "If / else", icon: "❓" },
  { key: "linkedin",  label: "LinkedIn",  icon: "in" }
];

function newStepId() { return `s_${Math.random().toString(36).slice(2, 8)}`; }

function emptyStep(type) {
  const id = newStepId();
  switch (type) {
    case "email":     return { id, type, subject: "", body: "" };
    case "sms":       return { id, type, body: "" };
    case "wait":      return { id, type, hours: 24 };
    case "condition": return { id, type, expression: "opened_email", trueNext: null, falseNext: null };
    case "linkedin":  return { id, type, note: "" };
    default:          return { id, type };
  }
}

export default function SequenceBuilder({ api }) {
  const [sequences, setSequences] = useState(null);
  const [error, setError] = useState("");
  const [openId, setOpenId] = useState("");
  const [name, setName] = useState("");
  const [steps, setSteps] = useState([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);

  async function refresh() {
    try {
      const r = await api("/api/crm/tube/sequences");
      setSequences(r.sequences || []);
    } catch (err) {
      setError(String(err && err.message || err));
    }
  }

  useEffect(() => { refresh(); }, []);

  const openSequence = useCallback(async (seq) => {
    setOpenId(seq.id);
    setName(seq.name);
    try {
      const r = await api(`/api/crm/tube/sequences/${encodeURIComponent(seq.id)}`);
      setSteps(Array.isArray(r.steps) ? r.steps : []);
    } catch {
      setSteps([]);
    }
    setDirty(false);
  }, [api]);

  const create = useCallback(async () => {
    if (!name.trim()) return;
    setBusy(true); setError("");
    try {
      const r = await api("/api/crm/tube/sequences", { method: "POST", body: { name: name.trim() } });
      await refresh();
      if (r.sequence?.id) {
        setOpenId(r.sequence.id);
        setSteps([]);
      }
      setName("");
    } catch (err) {
      setError(String(err && err.message || err));
    } finally {
      setBusy(false);
    }
  }, [api, name]);

  const save = useCallback(async () => {
    if (!openId) return;
    setBusy(true); setError("");
    try {
      await api(`/api/crm/tube/sequences/${encodeURIComponent(openId)}`, {
        method: "PUT", body: { name, steps }
      });
      setDirty(false);
      await refresh();
    } catch (err) {
      setError(String(err && err.message || err));
    } finally {
      setBusy(false);
    }
  }, [api, openId, name, steps]);

  const addStep = useCallback((type) => {
    setSteps(prev => [...prev, emptyStep(type)]);
    setDirty(true);
  }, []);

  const updateStep = useCallback((idx, patch) => {
    setSteps(prev => prev.map((s, i) => i === idx ? { ...s, ...patch } : s));
    setDirty(true);
  }, []);

  const removeStep = useCallback((idx) => {
    setSteps(prev => prev.filter((_, i) => i !== idx));
    setDirty(true);
  }, []);

  const moveStep = useCallback((idx, direction) => {
    setSteps(prev => {
      const next = prev.slice();
      const j = idx + direction;
      if (j < 0 || j >= next.length) return prev;
      [next[idx], next[j]] = [next[j], next[idx]];
      return next;
    });
    setDirty(true);
  }, []);

  const isValid = useMemo(() => {
    if (!openId) return false;
    for (const s of steps) {
      if (s.type === "email" && (!s.subject || !s.body)) return false;
      if (s.type === "sms" && !s.body) return false;
      if (s.type === "wait" && !(Number(s.hours) > 0)) return false;
    }
    return true;
  }, [openId, steps]);

  return (
    <div className="crm-tube-sequence">
      <header>
        <h3>Sequences</h3>
        <p className="muted">Multi-step outreach powered by Instantly and Closely. Conditional branches run on per-step events (opened / replied / clicked / booked).</p>
      </header>

      <div className="inline-form">
        <input value={name} onChange={e => setName(e.target.value)} placeholder="New sequence name" />
        <button className="mini-action" type="button" disabled={busy || !name.trim()} onClick={create}>
          {busy ? "Creating" : "Create sequence"}
        </button>
      </div>

      {error && <p className="crm-tube-error" role="alert">{error}</p>}

      {sequences && sequences.length > 0 && (
        <ul className="crm-sequence-list" aria-label="Existing sequences">
          {sequences.map(s => (
            <li key={s.id}>
              <button
                onClick={() => openSequence(s)}
                className={openId === s.id ? "is-active" : ""}
                aria-pressed={openId === s.id}
              >
                <strong>{s.name}</strong>
                <span className="muted">{s.step_count ?? "?"} steps</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {openId ? (
        <section className="crm-sequence-editor" aria-label="Sequence step editor">
          <div className="crm-sequence-editor-toolbar">
            <input
              value={name}
              onChange={(e) => { setName(e.target.value); setDirty(true); }}
              aria-label="Sequence name"
              placeholder="Sequence name"
            />
            <div className="crm-sequence-step-palette" role="toolbar" aria-label="Add step">
              {STEP_TYPES.map(t => (
                <button key={t.key} onClick={() => addStep(t.key)} title={`Add ${t.label}`}>
                  <span aria-hidden="true">{t.icon}</span> {t.label}
                </button>
              ))}
            </div>
            <button onClick={save} disabled={busy || !dirty || !isValid} className="primary">
              {busy ? "Saving" : "Save sequence"}
            </button>
          </div>

          {steps.length === 0
            ? <p className="muted">No steps yet. Add a step from the palette above to start the flow.</p>
            : <ol className="crm-sequence-steps" aria-label="Sequence steps">
                {steps.map((s, i) => (
                  <li key={s.id} className="crm-sequence-step">
                    <header>
                      <span className="crm-sequence-step-num">{i + 1}</span>
                      <strong>{STEP_TYPES.find(t => t.key === s.type)?.label || s.type}</strong>
                      <div className="crm-sequence-step-controls">
                        <button onClick={() => moveStep(i, -1)} disabled={i === 0} aria-label="Move up">↑</button>
                        <button onClick={() => moveStep(i, +1)} disabled={i === steps.length - 1} aria-label="Move down">↓</button>
                        <button onClick={() => removeStep(i)} aria-label="Remove step">×</button>
                      </div>
                    </header>
                    <div className="crm-sequence-step-body">
                      {s.type === "email" && (
                        <>
                          <label>
                            <span>Subject</span>
                            <input value={s.subject || ""} onChange={(e) => updateStep(i, { subject: e.target.value })} />
                          </label>
                          <label>
                            <span>Body</span>
                            <textarea rows={4} value={s.body || ""} onChange={(e) => updateStep(i, { body: e.target.value })} />
                          </label>
                        </>
                      )}
                      {s.type === "sms" && (
                        <label>
                          <span>Text</span>
                          <textarea rows={3} value={s.body || ""} onChange={(e) => updateStep(i, { body: e.target.value })} />
                        </label>
                      )}
                      {s.type === "wait" && (
                        <label>
                          <span>Wait (hours)</span>
                          <input type="number" min={1} value={s.hours || 0}
                            onChange={(e) => updateStep(i, { hours: Number(e.target.value) })} />
                        </label>
                      )}
                      {s.type === "condition" && (
                        <>
                          <label>
                            <span>If</span>
                            <select value={s.expression || "opened_email"} onChange={(e) => updateStep(i, { expression: e.target.value })}>
                              <option value="opened_email">Contact opened the previous email</option>
                              <option value="replied">Contact replied</option>
                              <option value="clicked_link">Contact clicked a link</option>
                              <option value="booked_meeting">Contact booked a meeting</option>
                              <option value="bounced">Previous email bounced</option>
                            </select>
                          </label>
                          <label>
                            <span>True branch →</span>
                            <select value={s.trueNext || ""} onChange={(e) => updateStep(i, { trueNext: e.target.value || null })}>
                              <option value="">Stop sequence</option>
                              {steps.map((s2, j) => s2.id !== s.id && (
                                <option key={s2.id} value={s2.id}>Step {j + 1} · {STEP_TYPES.find(t => t.key === s2.type)?.label}</option>
                              ))}
                            </select>
                          </label>
                          <label>
                            <span>False branch →</span>
                            <select value={s.falseNext || ""} onChange={(e) => updateStep(i, { falseNext: e.target.value || null })}>
                              <option value="">Continue</option>
                              {steps.map((s2, j) => s2.id !== s.id && (
                                <option key={s2.id} value={s2.id}>Step {j + 1} · {STEP_TYPES.find(t => t.key === s2.type)?.label}</option>
                              ))}
                            </select>
                          </label>
                        </>
                      )}
                      {s.type === "linkedin" && (
                        <label>
                          <span>Note for the operator</span>
                          <textarea rows={3} value={s.note || ""} onChange={(e) => updateStep(i, { note: e.target.value })} />
                        </label>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
          }
        </section>
      ) : null}
    </div>
  );
}
