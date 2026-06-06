// AISignals — local-model signals (lead score, win probability, NBA).
// M1 stub. The pipeline_ai_signals table is populated nightly by a worker
// that calls the local Ollama model (bge-m3 / gemma3:4b defaults).
// M2: live recompute on demand.

import React from "react";

const SIGNAL_TYPES = [
  { key: "lead_score",       label: "Lead score",         desc: "0..100 from enriched contact + activity recency." },
  { key: "win_probability",  label: "Win probability",    desc: "0..100 from deal stage, age, and last activity." },
  { key: "next_best_action", label: "Next best action",   desc: "Plain-language suggestion: who to call / when to follow up." },
  { key: "deal_health",      label: "Deal health",        desc: "Green / amber / red. Drops on missed follow-ups." }
];

export default function AISignals() {
  return (
    <div className="crm-pipeline-ai">
      <header><h3>AI signals</h3></header>
      <p className="muted">Computed locally on the sovereign Ollama instance — no provider data leaves the network.</p>
      <ul className="crm-pipeline-ai-list">
        {SIGNAL_TYPES.map(s => (
          <li key={s.key}>
            <strong>{s.label}</strong>
            <p className="muted">{s.desc}</p>
            <p className="muted"><code>pipeline_ai_signals.{s.key}</code></p>
          </li>
        ))}
      </ul>
      <p className="muted">Live recompute lands in M2 (a button on each deal drawer + a nightly worker).</p>
    </div>
  );
}
