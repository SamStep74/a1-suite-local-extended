// UnifiedInbox — conversations from respond.io (WA/Messenger/IG/Telegram),
// CloudTalk (calls), Dexatel (SMS), and Gmail (email) merged into one
// thread list. M1 stub: read-only list grouped by channel.

import React, { useEffect, useState } from "react";

const CHANNEL_LABELS = {
  whatsapp:  "WhatsApp",
  messenger: "Messenger",
  instagram: "Instagram",
  telegram:  "Telegram",
  sms:       "SMS",
  email:     "Email",
  call:      "Call"
};

export default function UnifiedInbox({ api }) {
  const [conversations, setConversations] = useState(null);
  const [activities, setActivities] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([
      api("/api/crm/pipeline/conversations?limit=50"),
      api("/api/crm/pipeline/activities?kind=call&limit=50")
    ])
      .then(([c, a]) => { setConversations(c.conversations); setActivities(a.activities); })
      .catch(err => setError(String(err && err.message || err)));
  }, []);

  if (error) return <div className="crm-pipeline-error" role="alert">{error}</div>;
  if (!conversations || !activities) return <div className="crm-pipeline-loading">Loading inbox…</div>;

  return (
    <div className="crm-pipeline-inbox">
      <section>
        <h3>Conversations</h3>
        {conversations.length === 0
          ? <p className="muted">No conversations yet. Connect respond.io or Dexatel to start receiving messages.</p>
          : (
            <ul className="crm-pipeline-inbox-list">
              {conversations.map(conv => (
                <li key={conv.id}>
                  <span className="crm-pipeline-channel">{CHANNEL_LABELS[conv.channel] || conv.channel}</span>
                  <strong>{conv.contact_name || "—"}</strong>
                  <p className="muted">{conv.last_message_body || conv.subject || "—"}</p>
                  <small className="muted">{(conv.last_message_at || "").slice(0, 19).replace("T", " ")}</small>
                </li>
              ))}
            </ul>
          )}
      </section>
      <section>
        <h3>Calls</h3>
        {activities.length === 0
          ? <p className="muted">No calls yet. Connect CloudTalk to start logging them here.</p>
          : (
            <ul className="crm-pipeline-inbox-list">
              {activities.map(call => (
                <li key={call.id}>
                  <span className="crm-pipeline-channel">Call</span>
                  <strong>{call.contact_name || call.deal_title || "—"}</strong>
                  <p className="muted">{call.subject || "—"}</p>
                  <small className="muted">{(call.occurred_at || "").slice(0, 19).replace("T", " ")}</small>
                </li>
              ))}
            </ul>
          )}
      </section>
    </div>
  );
}
